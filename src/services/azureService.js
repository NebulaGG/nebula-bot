const { ComputeManagementClient } = require('@azure/arm-compute');
const { NetworkManagementClient } = require('@azure/arm-network');
const { ResourceManagementClient } = require('@azure/arm-resources');
const { DefaultAzureCredential } = require('@azure/identity');
const { prisma } = require('../database');
const winston = require('winston');

// Configuração do logger
const logger = winston.createLogger({
  level: 'info',
  format: winston.format.combine(
    winston.format.timestamp(),
    winston.format.json()
  ),
  transports: [
    new winston.transports.Console(),
    new winston.transports.File({ filename: 'azure-service.log' })
  ]
});

class AzureService {
  // Validar nomes de recursos do Azure
  validateResourceName(name, resourceType) {
    const rules = {
      vm: {
        minLength: 1,
        maxLength: 64,
        pattern: /^[a-zA-Z0-9][a-zA-Z0-9\-]*[a-zA-Z0-9]$/,
        description: 'VM names must be 1-64 characters, start and end with alphanumeric, can contain hyphens'
      },
      disk: {
        minLength: 1,
        maxLength: 80,
        pattern: /^[a-zA-Z0-9][a-zA-Z0-9\-_.]*[a-zA-Z0-9]$/,
        description: 'Disk names must be 1-80 characters, start and end with alphanumeric, can contain hyphens, underscores, periods'
      },
      publicIp: {
        minLength: 1,
        maxLength: 80,
        pattern: /^[a-zA-Z0-9][a-zA-Z0-9\-_.]*[a-zA-Z0-9]$/,
        description: 'Public IP names must be 1-80 characters, start and end with alphanumeric, can contain hyphens, underscores, periods'
      },
      nic: {
        minLength: 1,
        maxLength: 80,
        pattern: /^[a-zA-Z0-9][a-zA-Z0-9\-_.]*[a-zA-Z0-9]$/,
        description: 'NIC names must be 1-80 characters, start and end with alphanumeric, can contain hyphens, underscores, periods'
      }
    };

    const rule = rules[resourceType];
    if (!rule) {
      throw new Error(`Tipo de recurso não suportado: ${resourceType}`);
    }

    // Verificar comprimento
    if (name.length < rule.minLength || name.length > rule.maxLength) {
      throw new Error(`Nome inválido para ${resourceType}: ${name}. ${rule.description}`);
    }

    // Verificar padrão
    if (!rule.pattern.test(name)) {
      throw new Error(`Nome inválido para ${resourceType}: ${name}. ${rule.description}`);
    }

    // Verificar caracteres especiais no início/fim
    if (name.length > 1 && (name.startsWith('-') || name.startsWith('_') || name.startsWith('.') ||
        name.endsWith('-') || name.endsWith('_') || name.endsWith('.'))) {
      throw new Error(`Nome inválido para ${resourceType}: ${name}. ${rule.description}`);
    }

    logger.info(`Nome validado com sucesso: ${name} (${resourceType})`);
    return true;
  }

  constructor() {
    this.credential = new DefaultAzureCredential();
    this.subscriptionId = process.env.AZURE_SUBSCRIPTION_ID;
    this.resourceGroupName = process.env.AZURE_RESOURCE_GROUP;
    this.location = process.env.AZURE_LOCATION || 'brazilsouth';
    
    // Extrair nomes dos recursos ou usar IDs completos conforme necessário
    this.vnetName = process.env.AZURE_VNET.includes('/') 
      ? process.env.AZURE_VNET.split('/').pop() 
      : process.env.AZURE_VNET;
    this.subnetName = process.env.AZURE_SUBNET;
    this.nsgId = process.env.AZURE_NSG;
    this.snapshotId = process.env.AZURE_SNAPSHOT;
    
    this.computeClient = new ComputeManagementClient(this.credential, this.subscriptionId);
    this.networkClient = new NetworkManagementClient(this.credential, this.subscriptionId);
    this.resourceClient = new ResourceManagementClient(this.credential, this.subscriptionId);
  }

  // Mapear número de vCPUs para SKU do Azure
  getVmSizeFromVCpus(vCpus) {
    const skuMap = {
    // Tesla T4
    4: 'Standard_NC4as_T4_v3',
    8: 'Standard_NC8as_T4_v3',
    16: 'Standard_NC16as_T4_v3',
    // A10
    6: 'Standard_NC4as_T4_v3',
    12: 'Standard_NC8as_T4_v3',
    36: 'Standard_NC16as_T4_v3'
    };
    
    const vmSize = skuMap[vCpus];
    if (!vmSize) {
      logger.warn(`vCPUs não suportado: ${vCpus}, usando padrão 4 vCPUs`);
      return skuMap[4]; // Fallback para 4 vCPUs
    }
    
    logger.info(`Mapeando ${vCpus} vCPUs para SKU: ${vmSize}`);
    return vmSize;
  }

  // Criar disco a partir de snapshot
  async createDiskFromSnapshot(diskName, sizeGB = 30) {
    try {
      this.validateResourceName(diskName, 'disk');
      logger.info(`Criando disco: ${diskName}`);
      
      // Obter informações do snapshot para garantir tamanho mínimo
      const snapshotName = this.snapshotId.split('/').pop();
      const snapshot = await this.computeClient.snapshots.get(
        this.resourceGroupName,
        snapshotName
      );
      
      // Usar o maior valor entre o tamanho solicitado e o tamanho do snapshot
      const finalSizeGB = Math.max(sizeGB, snapshot.diskSizeGB || 30);
      logger.info(`Tamanho do snapshot: ${snapshot.diskSizeGB}GB, tamanho final do disco: ${finalSizeGB}GB`);
      
      // Obter tipo de segurança do snapshot (se disponível)
      let securityType = null;
      if (snapshot.securityProfile && snapshot.securityProfile.securityType) {
        securityType = snapshot.securityProfile.securityType;
        logger.info(`Tipo de segurança do snapshot: ${securityType}`);
      }
      
      const diskParameters = {
        location: this.location,
        creationData: {
          createOption: 'Copy',
          sourceResourceId: this.snapshotId
        },
        diskSizeGB: finalSizeGB,
        sku: {
          name: 'Standard_LRS' // HDD padrão (mais barato)
        }
        // Nota: securityProfile não é suportado com createOption 'Copy'
        // O tipo de segurança é herdado automaticamente do snapshot
      };

      const result = await this.computeClient.disks.beginCreateOrUpdateAndWait(
        this.resourceGroupName,
        diskName,
        diskParameters
      );

      logger.info(`Disco criado com sucesso: ${diskName}`);
      return result;
    } catch (error) {
      logger.error(`Erro ao criar disco ${diskName}:`, error);
      throw error;
    }
  }

  // Verificar se disco está anexado a uma VM
  async checkDiskAttachment(diskName) {
    try {
      const disk = await this.computeClient.disks.get(
        this.resourceGroupName,
        diskName
      );
      
      if (disk.managedBy) {
        // Extrair nome da VM do ID
        const vmName = disk.managedBy.split('/').pop();
        logger.info(`Disco ${diskName} está anexado à VM: ${vmName}`);
        return vmName;
      }
      
      return null;
    } catch (error) {
      if (error.statusCode === 404) {
        logger.warn(`Disco ${diskName} não encontrado no Azure (pode ter sido deletado)`);
        return null;
      }
      logger.error(`Erro ao verificar anexação do disco ${diskName}:`, error);
      return null;
    }
  }

  // Verificar se disco existe na Azure e recriá-lo se necessário
  async ensureDiskExists(diskName, sizeGB = 30) {
    try {
      // Tentar obter o disco
      const disk = await this.computeClient.disks.get(
        this.resourceGroupName,
        diskName
      );
      
      logger.info(`Disco ${diskName} encontrado na Azure`);
      return disk;
    } catch (error) {
      if (error.statusCode === 404) {
        logger.warn(`Disco ${diskName} não encontrado na Azure, recriando automaticamente...`);
        
        try {
          // Recriar o disco a partir do snapshot
          const newDisk = await this.createDiskFromSnapshot(diskName, sizeGB);
          logger.info(`Disco ${diskName} recriado com sucesso na Azure`);
          return newDisk;
        } catch (createError) {
          logger.error(`Erro ao recriar disco ${diskName}:`, createError);
          throw new Error(`Falha ao recriar disco ${diskName}: ${createError.message}`);
        }
      } else {
        logger.error(`Erro ao verificar existência do disco ${diskName}:`, error);
        throw error;
      }
    }
  }

  // Criar máquina virtual
  async createVirtualMachine(vmName, diskName, publicIpName, nicName, vCpus = 4) {
    try {
      // Validar nomes dos recursos
      this.validateResourceName(vmName, 'vm');
      this.validateResourceName(diskName, 'disk');
      this.validateResourceName(publicIpName, 'publicIp');
      this.validateResourceName(nicName, 'nic');
      
      logger.info(`Criando VM: ${vmName} com ${vCpus} vCPUs`);
      console.log(`[DEBUG] createVirtualMachine - vCpus recebido: ${vCpus}`);

      // 0. Verificar se o disco existe na Azure e recriá-lo se necessário
      // Buscar informações do disco no banco de dados para obter o tamanho correto
      let diskSizeGB = 256; // Tamanho padrão
      try {
        const diskFromDb = await prisma.disk.findFirst({
          where: { name: diskName }
        });
        if (diskFromDb && diskFromDb.sizeGB) {
          diskSizeGB = diskFromDb.sizeGB;
          logger.info(`Tamanho do disco obtido do banco de dados: ${diskSizeGB}GB`);
        }
      } catch (dbError) {
        logger.warn(`Erro ao buscar tamanho do disco no banco: ${dbError.message}`);
      }
      
      await this.ensureDiskExists(diskName, diskSizeGB);
      
      // 1. Verificar se o disco está anexado a outra VM
      const attachedVmName = await this.checkDiskAttachment(diskName);
      if (attachedVmName && attachedVmName !== vmName) {
        logger.info(`Deletando VM anterior: ${attachedVmName}`);
        await this.deleteVirtualMachine(attachedVmName);
        
        // Aguardar e verificar se o disco foi realmente desanexado
        let attempts = 0;
        const maxAttempts = 12; // 60 segundos total
        
        while (attempts < maxAttempts) {
          await new Promise(resolve => setTimeout(resolve, 5000));
          const stillAttached = await this.checkDiskAttachment(diskName);
          
          if (!stillAttached) {
            logger.info(`Disco ${diskName} foi desanexado com sucesso`);
            break;
          }
          
          attempts++;
          logger.info(`Aguardando desanexação do disco... tentativa ${attempts}/${maxAttempts}`);
          
          if (attempts === maxAttempts) {
            throw new Error(`Timeout: Disco ${diskName} ainda está anexado após ${maxAttempts * 5} segundos`);
          }
        }
      }

      // 2. Verificar tipo de segurança do disco
      let diskSecurityType = null;
      try {
        const disk = await this.computeClient.disks.get(this.resourceGroupName, diskName);
        if (disk.securityProfile && disk.securityProfile.securityType) {
          diskSecurityType = disk.securityProfile.securityType;
          logger.info(`Tipo de segurança do disco: ${diskSecurityType}`);
        }
      } catch (error) {
        logger.warn(`Não foi possível verificar tipo de segurança do disco: ${error.message}`);
      }

      // 3. Criar IP público
      const publicIp = await this.createPublicIP(publicIpName);
      
      // 4. Criar interface de rede
      const networkInterface = await this.createNetworkInterface(nicName, publicIp.id);
      
      // 5. Criar VM
      const vmSize = this.getVmSizeFromVCpus(vCpus);
      const vmParameters = {
        location: this.location,
        hardwareProfile: {
          vmSize: vmSize // SKU baseado no número de vCPUs selecionado
        },
        priority: 'Spot', // Usar instâncias Spot para economia
        evictionPolicy: 'Delete', // Deletar VM quando removida do Spot (mantém apenas o disco)
        billingProfile: {
          maxPrice: -1 // Preço máximo (-1 = preço atual do mercado)
        },
        storageProfile: {
          osDisk: {
            name: diskName,
            createOption: 'Attach',
            managedDisk: {
              id: `/subscriptions/${this.subscriptionId}/resourceGroups/${this.resourceGroupName}/providers/Microsoft.Compute/disks/${diskName}`
            },
            osType: 'Windows'
          }
        },
        networkProfile: {
          networkInterfaces: [
            {
              id: networkInterface.id,
              primary: true
            }
          ]
        }
      };
      
      // Adicionar securityProfile apenas se o disco tiver um tipo de segurança específico
      if (diskSecurityType) {
        vmParameters.securityProfile = {
          securityType: diskSecurityType
        };
        logger.info(`Configurando VM com tipo de segurança: ${diskSecurityType}`);
      } else {
        // Para discos sem tipo de segurança específico, não definir securityProfile
        // Isso permite que o Azure use as configurações padrão
        logger.info('Disco sem tipo de segurança específico, usando configurações padrão da VM');
      }

      const result = await this.computeClient.virtualMachines.beginCreateOrUpdateAndWait(
        this.resourceGroupName,
        vmName,
        vmParameters
      );

      // Obter IP público
      const publicIpInfo = await this.networkClient.publicIPAddresses.get(
        this.resourceGroupName,
        publicIpName
      );

      logger.info(`VM criada com sucesso: ${vmName}`);
      return {
        vm: result,
        publicIp: publicIpInfo.ipAddress,
        privateIp: networkInterface.ipConfigurations[0].privateIPAddress
      };
    } catch (error) {
      logger.error(`Erro ao criar VM ${vmName}:`, error);
      
      // Verificar se é erro de cota do Azure
      if (error.code === 'OperationNotAllowed' || 
          error.code === 'QuotaExceeded' ||
          error.code === 'LowPriorityCoresQuotaExceeded' ||
          (error.message && (
            error.message.includes('quota') ||
            error.message.includes('LowPriorityCores') ||
            error.message.includes('OperationNotAllowed') ||
            error.message.includes('cores quota') ||
            error.message.includes('insufficient quota')
          ))) {
        
        logger.warn(`Erro de cota detectado para VM ${vmName}: ${error.message}`);
        
        // Criar erro customizado com mensagem amigável
        const quotaError = new Error('Não há recursos disponíveis na Azure para iniciar sua máquina no momento.');
        quotaError.isQuotaError = true;
        quotaError.originalError = error;
        throw quotaError;
      }
      
      // Para outros tipos de erro, manter comportamento original
      throw error;
    }
  }

  // Criar IP público
  async createPublicIP(publicIpName) {
    try {
      this.validateResourceName(publicIpName, 'publicIp');
      const publicIpParameters = {
        location: this.location,
        publicIPAllocationMethod: 'Static',
        sku: {
          name: 'Standard'
        }
      };

      return await this.networkClient.publicIPAddresses.beginCreateOrUpdateAndWait(
        this.resourceGroupName,
        publicIpName,
        publicIpParameters
      );
    } catch (error) {
      logger.error(`Erro ao criar IP público ${publicIpName}:`, error);
      throw error;
    }
  }

  // Criar interface de rede
  async createNetworkInterface(nicName, publicIpId) {
    try {
      this.validateResourceName(nicName, 'nic');
      // Usar o ID completo da subnet do .env ou construir se for apenas o nome
      const subnetId = this.subnetName.startsWith('/subscriptions/') 
        ? this.subnetName 
        : `/subscriptions/${this.subscriptionId}/resourceGroups/${this.resourceGroupName}/providers/Microsoft.Network/virtualNetworks/${this.vnetName}/subnets/${this.subnetName}`;
      
      const nicParameters = {
        location: this.location,
        ipConfigurations: [
          {
            name: 'ipconfig1',
            subnet: {
              id: subnetId
            },
            publicIPAddress: {
              id: publicIpId
            },
            privateIPAllocationMethod: 'Dynamic'
          }
        ],
        networkSecurityGroup: {
          id: this.nsgId
        }
      };

      return await this.networkClient.networkInterfaces.beginCreateOrUpdateAndWait(
        this.resourceGroupName,
        nicName,
        nicParameters
      );
    } catch (error) {
      logger.error(`Erro ao criar interface de rede ${nicName}:`, error);
      throw error;
    }
  }

  // Iniciar VM
  async startVirtualMachine(vmName) {
    try {
      logger.info(`Iniciando VM: ${vmName}`);
      await this.computeClient.virtualMachines.beginStartAndWait(
        this.resourceGroupName,
        vmName
      );
      logger.info(`VM iniciada com sucesso: ${vmName}`);
      return true;
    } catch (error) {
      logger.error(`Erro ao iniciar VM ${vmName}:`, error);
      throw error;
    }
  }

  // Parar VM
  async stopVirtualMachine(vmName) {
    try {
      logger.info(`Parando VM: ${vmName}`);
      await this.computeClient.virtualMachines.beginPowerOffAndWait(
        this.resourceGroupName,
        vmName
      );
      logger.info(`VM parada com sucesso: ${vmName}`);
      return true;
    } catch (error) {
      logger.error(`Erro ao parar VM ${vmName}:`, error);
      throw error;
    }
  }

  // Reiniciar VM
  async restartVirtualMachine(vmName) {
    try {
      logger.info(`Reiniciando VM: ${vmName}`);
      await this.computeClient.virtualMachines.beginRestartAndWait(
        this.resourceGroupName,
        vmName
      );
      logger.info(`VM reiniciada com sucesso: ${vmName}`);
      return true;
    } catch (error) {
      logger.error(`Erro ao reiniciar VM ${vmName}:`, error);
      throw error;
    }
  }

  // Deletar VM (mantendo disco)
  async deleteVirtualMachine(vmName) {
    try {
      logger.info(`Deletando VM: ${vmName}`);
      
      // Obter informações da VM antes de deletar
      const vm = await this.computeClient.virtualMachines.get(
        this.resourceGroupName,
        vmName
      );

      // Obter informações da NIC antes de deletar a VM
      const nicName = vm.networkProfile.networkInterfaces[0].id.split('/').pop();
      const nic = await this.networkClient.networkInterfaces.get(
        this.resourceGroupName,
        nicName
      );

      let publicIpName = null;
      if (nic.ipConfigurations[0].publicIPAddress) {
        publicIpName = nic.ipConfigurations[0].publicIPAddress.id.split('/').pop();
      }

      // Deletar VM primeiro
      await this.computeClient.virtualMachines.beginDeleteAndWait(
        this.resourceGroupName,
        vmName
      );

      // Deletar interface de rede (isso automaticamente desassocia o IP público)
      await this.networkClient.networkInterfaces.beginDeleteAndWait(
        this.resourceGroupName,
        nicName
      );

      // Agora deletar o IP público (se existir)
      if (publicIpName) {
        await this.networkClient.publicIPAddresses.beginDeleteAndWait(
          this.resourceGroupName,
          publicIpName
        );
      }

      logger.info(`VM deletada com sucesso: ${vmName}`);
      return true;
    } catch (error) {
      logger.error(`Erro ao deletar VM ${vmName}:`, error);
      throw error;
    }
  }

  // Obter status da VM
  async getVMStatus(vmName) {
    try {
      const instanceView = await this.computeClient.virtualMachines.instanceView(
        this.resourceGroupName,
        vmName
      );

      const powerState = instanceView.statuses.find(status => 
        status.code.startsWith('PowerState/')
      );

      return powerState ? powerState.code.replace('PowerState/', '') : 'unknown';
    } catch (error) {
      if (error.statusCode === 404) {
        logger.warn(`VM ${vmName} não encontrada no Azure (pode ter sido deletada)`);
        return 'stopped';
      }
      logger.error(`Erro ao obter status da VM ${vmName}:`, error);
      return 'error';
    }
  }

  // Deletar todas as VMs (manutenção)
  async deleteAllVirtualMachines() {
    try {
      logger.info('Iniciando manutenção: deletando todas as VMs');
      
      const vms = await this.computeClient.virtualMachines.list(this.resourceGroupName);
      const deletePromises = [];

      for await (const vm of vms) {
        deletePromises.push(this.deleteVirtualMachine(vm.name));
      }

      await Promise.allSettled(deletePromises);
      
      // Nota: A atualização do status no banco é feita pelo maintenanceService
      // para evitar conflitos de constraint única

      logger.info('Manutenção concluída: todas as VMs foram deletadas');
      return true;
    } catch (error) {
      logger.error('Erro durante manutenção:', error);
      throw error;
    }
  }



  // Verificar se uma VM realmente existe no Azure
  async verifyVMExists(vmName) {
    try {
      await this.computeClient.virtualMachines.get(this.resourceGroupName, vmName);
      return true;
    } catch (error) {
      if (error.statusCode === 404) {
        return false;
      }
      logger.error(`Erro ao verificar existência da VM ${vmName}:`, error);
      throw error;
    }
  }

  // Listar todos os discos disponíveis no Azure
  async listAllDisks() {
    try {
      logger.info('Listando todos os discos no Azure');
      const disks = [];
      const azureDisks = await this.computeClient.disks.list(this.resourceGroupName);
      
      for await (const disk of azureDisks) {
        const isAttached = disk.managedBy ? true : false;
        const attachedVmName = isAttached ? disk.managedBy.split('/').pop() : null;
        
        disks.push({
          name: disk.name,
          id: disk.id,
          sizeGB: disk.diskSizeGB,
          isAttached: isAttached,
          attachedVmName: attachedVmName,
          diskState: disk.diskState,
          location: disk.location
        });
      }
      
      logger.info(`Encontrados ${disks.length} discos no Azure`);
      return disks;
    } catch (error) {
      logger.error('Erro ao listar discos do Azure:', error);
      throw error;
    }
  }

  // Listar todas as VMs no Azure
  async listAllVirtualMachines() {
    try {
      logger.info('Listando todas as VMs no Azure');
      const vms = [];
      const azureVMs = await this.computeClient.virtualMachines.list(this.resourceGroupName);
      
      for await (const vm of azureVMs) {
        // Obter status da VM
        const status = await this.getVMStatus(vm.name);
        
        // Obter informações de rede
        let publicIp = null;
        let privateIp = null;
        
        if (vm.networkProfile && vm.networkProfile.networkInterfaces) {
          for (const nicRef of vm.networkProfile.networkInterfaces) {
            const nicName = nicRef.id.split('/').pop();
            try {
              const nic = await this.networkClient.networkInterfaces.get(
                this.resourceGroupName,
                nicName
              );
              
              if (nic.ipConfigurations && nic.ipConfigurations[0]) {
                privateIp = nic.ipConfigurations[0].privateIPAddress;
                
                if (nic.ipConfigurations[0].publicIPAddress) {
                  const publicIpName = nic.ipConfigurations[0].publicIPAddress.id.split('/').pop();
                  const publicIpResource = await this.networkClient.publicIPAddresses.get(
                    this.resourceGroupName,
                    publicIpName
                  );
                  publicIp = publicIpResource.ipAddress;
                }
              }
            } catch (error) {
              logger.warn(`Erro ao obter informações de rede para VM ${vm.name}:`, error.message);
            }
          }
        }
        
        vms.push({
          name: vm.name,
          id: vm.id,
          status: status,
          publicIp: publicIp,
          privateIp: privateIp,
          vmSize: vm.hardwareProfile ? vm.hardwareProfile.vmSize : null,
          location: vm.location
        });
      }
      
      logger.info(`Encontradas ${vms.length} VMs no Azure`);
      return vms;
    } catch (error) {
      logger.error('Erro ao listar VMs do Azure:', error);
      throw error;
    }
  }

  // Encontrar VM por endereço IP
  async findVMByIP(targetIP) {
    try {
      logger.info(`Procurando VM com IP: ${targetIP}`);
      const vms = await this.listAllVirtualMachines();
      
      const foundVM = vms.find(vm => 
        vm.publicIp === targetIP || vm.privateIp === targetIP
      );
      
      if (foundVM) {
        logger.info(`VM encontrada: ${foundVM.name} com IP ${targetIP}`);
        
        // Buscar detalhes completos da VM incluindo storageProfile
        try {
          const vmDetails = await this.computeClient.virtualMachines.get(
            this.resourceGroupName, 
            foundVM.name
          );
          
          // Retornar VM com detalhes completos incluindo storageProfile
          return {
            ...foundVM,
            storageProfile: vmDetails.storageProfile,
            networkProfile: vmDetails.networkProfile,
            hardwareProfile: vmDetails.hardwareProfile
          };
        } catch (detailsError) {
          logger.warn(`Erro ao buscar detalhes da VM ${foundVM.name}:`, detailsError.message);
          // Retornar VM básica se não conseguir buscar detalhes
          return foundVM;
        }
      } else {
        logger.warn(`Nenhuma VM encontrada com IP: ${targetIP}`);
        return null;
      }
    } catch (error) {
      logger.error(`Erro ao procurar VM por IP ${targetIP}:`, error);
      throw error;
    }
  }

  // Sincronizar VMs do banco de dados com Azure
  // Método para buscar VM por IP público
  async findVMByPublicIP(publicIP) {
    try {
      const vms = await this.computeClient.virtualMachines.list(this.resourceGroupName);
      
      for await (const vm of vms) {
        try {
          const vmDetails = await this.computeClient.virtualMachines.get(this.resourceGroupName, vm.name);
          
          if (vmDetails.networkProfile && vmDetails.networkProfile.networkInterfaces) {
            for (const nicRef of vmDetails.networkProfile.networkInterfaces) {
              const nicName = nicRef.id.split('/').pop();
              const nic = await this.networkClient.networkInterfaces.get(this.resourceGroupName, nicName);
              
              if (nic.ipConfigurations) {
                for (const ipConfig of nic.ipConfigurations) {
                  if (ipConfig.publicIPAddress) {
                    const publicIpName = ipConfig.publicIPAddress.id.split('/').pop();
                    const publicIpDetails = await this.networkClient.publicIPAddresses.get(this.resourceGroupName, publicIpName);
                    
                    if (publicIpDetails.ipAddress === publicIP) {
                      return vm;
                    }
                  }
                }
              }
            }
          }
        } catch (error) {
          logger.warn(`Erro ao verificar VM ${vm.name}:`, error.message);
          continue;
        }
      }
      
      return null;
    } catch (error) {
      logger.error('Erro ao buscar VM por IP público:', error);
      throw error;
    }
  }

  // Método para buscar informações completas de uma VM por nome do disco
  async getVMInfoByDiskName(diskName) {
    try {
      const vms = await this.computeClient.virtualMachines.list(this.resourceGroupName);
      
      for await (const vm of vms) {
        try {
          const vmDetails = await this.computeClient.virtualMachines.get(this.resourceGroupName, vm.name);
          
          // Verificar se a VM tem o disco anexado
          if (vmDetails.storageProfile && vmDetails.storageProfile.osDisk) {
            const attachedDiskName = vmDetails.storageProfile.osDisk.name;
            if (attachedDiskName === diskName) {
              // Buscar status da VM
              const status = await this.getVMStatus(vm.name);
              
              // Buscar IPs
              const { publicIp, privateIp } = await this.getVMIPs(vm.name);
              
              return {
                name: vm.name,
                azureVmId: vm.id,
                azureVmName: vm.name,
                status: this.mapAzureStatusToVMStatus(status),
                publicIp,
                privateIp,
                diskName: attachedDiskName,
                location: vm.location,
                vmSize: vmDetails.hardwareProfile?.vmSize
              };
            }
          }
        } catch (error) {
          logger.warn(`Erro ao verificar VM ${vm.name}:`, error.message);
          continue;
        }
      }
      
      return null;
    } catch (error) {
      logger.error('Erro ao buscar VM por nome do disco:', error);
      throw error;
    }
  }

  // Método para buscar IPs de uma VM
  async getVMIPs(vmName) {
    try {
      const vmDetails = await this.computeClient.virtualMachines.get(this.resourceGroupName, vmName);
      let publicIp = null;
      let privateIp = null;
      
      if (vmDetails.networkProfile && vmDetails.networkProfile.networkInterfaces) {
        for (const nicRef of vmDetails.networkProfile.networkInterfaces) {
          const nicName = nicRef.id.split('/').pop();
          const nic = await this.networkClient.networkInterfaces.get(this.resourceGroupName, nicName);
          
          if (nic.ipConfigurations) {
            for (const ipConfig of nic.ipConfigurations) {
              // IP privado
              if (ipConfig.privateIPAddress) {
                privateIp = ipConfig.privateIPAddress;
              }
              
              // IP público
              if (ipConfig.publicIPAddress) {
                const publicIpName = ipConfig.publicIPAddress.id.split('/').pop();
                const publicIpDetails = await this.networkClient.publicIPAddresses.get(this.resourceGroupName, publicIpName);
                publicIp = publicIpDetails.ipAddress;
              }
            }
          }
        }
      }
      
      return { publicIp, privateIp };
    } catch (error) {
      logger.error(`Erro ao buscar IPs da VM ${vmName}:`, error);
      return { publicIp: null, privateIp: null };
    }
  }

  // Método para mapear status do Azure para VMStatus
  mapAzureStatusToVMStatus(azureStatus) {
    switch (azureStatus?.toLowerCase()) {
      case 'running':
        return 'RUNNING';
      case 'stopped':
      case 'deallocated':
        return 'STOPPED';
      case 'starting':
        return 'STARTING';
      case 'stopping':
        return 'STOPPING';
      default:
        return 'STOPPED';
    }
  }

  // Método para verificar se um disco tem VM anexada
  async isDiskAttachedToVM(diskName) {
    try {
      const vmInfo = await this.getVMInfoByDiskName(diskName);
      return vmInfo !== null;
    } catch (error) {
      logger.error(`Erro ao verificar se disco ${diskName} está anexado:`, error);
      return false;
    }
  }

  // Método para listar todas as VMs com informações de disco
  async listAllVMsWithDiskInfo() {
    try {
      const vms = await this.computeClient.virtualMachines.list(this.resourceGroupName);
      const vmList = [];
      
      for await (const vm of vms) {
        try {
          const vmDetails = await this.computeClient.virtualMachines.get(this.resourceGroupName, vm.name);
          const status = await this.getVMStatus(vm.name);
          const { publicIp, privateIp } = await this.getVMIPs(vm.name);
          
          let diskName = null;
          if (vmDetails.storageProfile && vmDetails.storageProfile.osDisk) {
            diskName = vmDetails.storageProfile.osDisk.name;
          }
          
          vmList.push({
            name: vm.name,
            azureVmId: vm.id,
            azureVmName: vm.name,
            status: this.mapAzureStatusToVMStatus(status),
            publicIp,
            privateIp,
            diskName,
            location: vm.location,
            vmSize: vmDetails.hardwareProfile?.vmSize
          });
        } catch (error) {
          logger.warn(`Erro ao processar VM ${vm.name}:`, error.message);
          continue;
        }
      }
      
      return vmList;
    } catch (error) {
      logger.error('Erro ao listar VMs com informações de disco:', error);
      throw error;
    }
  }

  // Sincronizar e remover recursos órfãos do Azure (que não estão no banco de dados)
  async cleanupOrphanedAzureResources() {
    try {
      logger.info('🧹 Iniciando limpeza de recursos órfãos no Azure');
      
      const results = {
        orphanedVMs: [], // Mantido para compatibilidade, mas agora contém recursos de rede
        orphanedDisks: [],
        orphanedPublicIPs: [],
        orphanedNICs: [],
        errors: []
      };

      // 1. Limpar recursos de rede órfãos (NICs e IPs públicos não utilizados)
      try {
        const networkResults = await this.cleanupOrphanedAzureVMs();
        // Separar NICs e IPs públicos dos resultados
        const nics = networkResults.filter(item => item.name && item.name.includes('nic'));
        const ips = networkResults.filter(item => item.ipAddress);
        
        results.orphanedVMs = networkResults; // Para compatibilidade com relatórios
        results.orphanedNICs = nics;
        results.orphanedPublicIPs = ips;
        
        logger.info(`✅ Recursos de rede órfãos removidos: ${networkResults.length} (${nics.length} NICs, ${ips.length} IPs)`);
      } catch (error) {
        logger.error('❌ Erro ao limpar recursos de rede órfãos:', error);
        results.errors.push({ type: 'NetworkResources', error: error.message });
      }

      // 2. Limpar discos órfãos
      try {
        const diskResults = await this.cleanupOrphanedAzureDisks();
        results.orphanedDisks = diskResults;
        logger.info(`✅ Discos órfãos removidos: ${diskResults.length}`);
      } catch (error) {
        logger.error('❌ Erro ao limpar discos órfãos:', error);
        results.errors.push({ type: 'Discos', error: error.message });
      }

      const totalCleaned = results.orphanedVMs.length + results.orphanedDisks.length;
      
      logger.info(`🎯 Limpeza concluída: ${totalCleaned} recursos órfãos removidos`);
      return results;
    } catch (error) {
      logger.error('❌ Erro geral na limpeza de recursos órfãos:', error);
      throw error;
    }
  }

  // Limpar recursos de rede órfãos (NICs e IPs públicos não utilizados)
  async cleanupOrphanedAzureVMs() {
    try {
      logger.info('🔍 Verificando recursos de rede órfãos no Azure...');
      
      const results = {
        orphanedNICs: [],
        orphanedPublicIPs: [],
        errors: []
      };

      // 1. Limpar NICs órfãos (não anexados a VMs)
      try {
        logger.info('🔌 Verificando NICs órfãos...');
        const azureNICs = [];
        const nics = await this.networkClient.networkInterfaces.list(this.resourceGroupName);
        
        for await (const nic of nics) {
          azureNICs.push({
            name: nic.name,
            id: nic.id,
            isAttached: nic.virtualMachine ? true : false,
            publicIPId: nic.ipConfigurations?.[0]?.publicIPAddress?.id || null
          });
        }

        // Filtrar NICs não anexados (órfãos)
        const orphanedNICs = azureNICs.filter(nic => !nic.isAttached);
        logger.info(`📊 Encontrados ${orphanedNICs.length} NICs órfãos`);

        // Remover NICs órfãos
        for (const orphanedNIC of orphanedNICs) {
          try {
            logger.info(`🗑️ Removendo NIC órfão: ${orphanedNIC.name}`);
            
            await this.networkClient.networkInterfaces.beginDeleteAndWait(
              this.resourceGroupName,
              orphanedNIC.name
            );
            
            results.orphanedNICs.push(orphanedNIC);
            logger.info(`✅ NIC órfão removido: ${orphanedNIC.name}`);
          } catch (error) {
            logger.error(`❌ Erro ao remover NIC órfão ${orphanedNIC.name}:`, error.message);
            results.errors.push({ type: 'NIC', name: orphanedNIC.name, error: error.message });
          }
        }
      } catch (error) {
        logger.error('❌ Erro ao processar NICs órfãos:', error.message);
        results.errors.push({ type: 'NICs_GENERAL', error: error.message });
      }

      // 2. Limpar IPs públicos órfãos (não anexados a NICs)
      try {
        logger.info('🌐 Verificando IPs públicos órfãos...');
        const azurePublicIPs = [];
        const publicIPs = await this.networkClient.publicIPAddresses.list(this.resourceGroupName);
        
        for await (const publicIP of publicIPs) {
          azurePublicIPs.push({
            name: publicIP.name,
            id: publicIP.id,
            ipAddress: publicIP.ipAddress,
            isAttached: publicIP.ipConfiguration ? true : false
          });
        }

        // Filtrar IPs públicos não anexados (órfãos)
        const orphanedPublicIPs = azurePublicIPs.filter(ip => !ip.isAttached);
        logger.info(`📊 Encontrados ${orphanedPublicIPs.length} IPs públicos órfãos`);

        // Remover IPs públicos órfãos
        for (const orphanedIP of orphanedPublicIPs) {
          try {
            logger.info(`🗑️ Removendo IP público órfão: ${orphanedIP.name} (${orphanedIP.ipAddress})`);
            
            await this.networkClient.publicIPAddresses.beginDeleteAndWait(
              this.resourceGroupName,
              orphanedIP.name
            );
            
            results.orphanedPublicIPs.push(orphanedIP);
            logger.info(`✅ IP público órfão removido: ${orphanedIP.name}`);
          } catch (error) {
            logger.error(`❌ Erro ao remover IP público órfão ${orphanedIP.name}:`, error.message);
            results.errors.push({ type: 'PublicIP', name: orphanedIP.name, error: error.message });
          }
        }
      } catch (error) {
        logger.error('❌ Erro ao processar IPs públicos órfãos:', error.message);
        results.errors.push({ type: 'PublicIPs_GENERAL', error: error.message });
      }

      const totalCleaned = results.orphanedNICs.length + results.orphanedPublicIPs.length;
      logger.info(`🎯 Limpeza de recursos de rede concluída: ${totalCleaned} recursos órfãos removidos`);
      
      // Retornar no formato esperado pela função cleanupOrphanedAzureResources
      return [...results.orphanedNICs, ...results.orphanedPublicIPs];
    } catch (error) {
      logger.error('❌ Erro ao limpar recursos de rede órfãos:', error);
      throw error;
    }
  }

  // Limpar discos órfãos do Azure
  async cleanupOrphanedAzureDisks() {
    try {
      logger.info('🔍 Verificando discos órfãos no Azure...');
      
      // Buscar todos os discos no Azure
      const azureDisks = [];
      const disks = await this.computeClient.disks.list(this.resourceGroupName);
      for await (const disk of disks) {
        azureDisks.push({
          name: disk.name,
          id: disk.id,
          isAttached: disk.managedBy ? true : false,
          sizeGB: disk.diskSizeGB
        });
      }

      // Buscar todos os discos registrados no banco de dados
      let dbDisks = [];
      try {
        if (prisma && prisma.disk) {
          dbDisks = await prisma.disk.findMany({
            select: {
              azureDiskId: true,
              name: true
            },
            where: {
              azureDiskId: {
                not: null
              }
            }
          });
        } else {
          logger.warn('⚠️ Prisma não disponível, considerando todos os discos como órfãos');
        }
      } catch (error) {
        logger.warn('⚠️ Erro ao acessar banco de dados, considerando todos os discos como órfãos:', error.message);
      }

      const dbDiskNames = dbDisks.map(disk => {
        // Extrair nome do disco do ID completo do Azure
        if (disk.azureDiskId && disk.azureDiskId.includes('/')) {
          return disk.azureDiskId.split('/').pop();
        }
        return disk.azureDiskId;
      }).filter(Boolean);
      
      // Identificar discos órfãos (no Azure mas não no banco) e não anexados
      const orphanedDisks = azureDisks.filter(azureDisk => 
        !dbDiskNames.includes(azureDisk.name) && !azureDisk.isAttached
      );

      logger.info(`📊 Encontrados ${orphanedDisks.length} discos órfãos no Azure`);

      // Remover discos órfãos
      const removedDisks = [];
      for (const orphanedDisk of orphanedDisks) {
        try {
          logger.info(`🗑️ Removendo disco órfão: ${orphanedDisk.name}`);
          
          await this.computeClient.disks.beginDeleteAndWait(
            this.resourceGroupName,
            orphanedDisk.name
          );
          
          removedDisks.push(orphanedDisk);
          logger.info(`✅ Disco órfão removido: ${orphanedDisk.name}`);
        } catch (error) {
          logger.error(`❌ Erro ao remover disco órfão ${orphanedDisk.name}:`, error);
        }
      }

      return removedDisks;
    } catch (error) {
      logger.error('❌ Erro ao limpar discos órfãos do Azure:', error);
      throw error;
    }
  }

  // Limpar IPs públicos órfãos
  async cleanupOrphanedPublicIPs() {
    try {
      logger.info('🔍 Verificando IPs públicos órfãos no Azure...');
      
      // Buscar todos os IPs públicos no Azure
      const azurePublicIPs = [];
      const publicIPs = await this.networkClient.publicIPAddresses.list(this.resourceGroupName);
      for await (const publicIP of publicIPs) {
        azurePublicIPs.push({
          name: publicIP.name,
          id: publicIP.id,
          ipAddress: publicIP.ipAddress,
          isAttached: publicIP.ipConfiguration ? true : false
        });
      }

      // Filtrar IPs públicos não anexados (órfãos)
      const orphanedPublicIPs = azurePublicIPs.filter(ip => !ip.isAttached);

      logger.info(`📊 Encontrados ${orphanedPublicIPs.length} IPs públicos órfãos no Azure`);

      // Remover IPs públicos órfãos
      const removedIPs = [];
      for (const orphanedIP of orphanedPublicIPs) {
        try {
          logger.info(`🗑️ Removendo IP público órfão: ${orphanedIP.name}`);
          
          await this.networkClient.publicIPAddresses.beginDeleteAndWait(
            this.resourceGroupName,
            orphanedIP.name
          );
          
          removedIPs.push(orphanedIP);
          logger.info(`✅ IP público órfão removido: ${orphanedIP.name}`);
        } catch (error) {
          logger.error(`❌ Erro ao remover IP público órfão ${orphanedIP.name}:`, error);
        }
      }

      return removedIPs;
    } catch (error) {
      logger.error('❌ Erro ao limpar IPs públicos órfãos do Azure:', error);
      throw error;
    }
  }

  // Limpar NICs órfãos
  async cleanupOrphanedNICs() {
    try {
      logger.info('🔍 Verificando NICs órfãos no Azure...');
      
      // Buscar todos os NICs no Azure
      const azureNICs = [];
      const nics = await this.networkClient.networkInterfaces.list(this.resourceGroupName);
      for await (const nic of nics) {
        azureNICs.push({
          name: nic.name,
          id: nic.id,
          isAttached: nic.virtualMachine ? true : false
        });
      }

      // Filtrar NICs não anexados (órfãos)
      const orphanedNICs = azureNICs.filter(nic => !nic.isAttached);

      logger.info(`📊 Encontrados ${orphanedNICs.length} NICs órfãos no Azure`);

      // Remover NICs órfãos
      const removedNICs = [];
      for (const orphanedNIC of orphanedNICs) {
        try {
          logger.info(`🗑️ Removendo NIC órfão: ${orphanedNIC.name}`);
          
          await this.networkClient.networkInterfaces.beginDeleteAndWait(
            this.resourceGroupName,
            orphanedNIC.name
          );
          
          removedNICs.push(orphanedNIC);
          logger.info(`✅ NIC órfão removido: ${orphanedNIC.name}`);
        } catch (error) {
          logger.error(`❌ Erro ao remover NIC órfão ${orphanedNIC.name}:`, error);
        }
      }

      return removedNICs;
    } catch (error) {
      logger.error('❌ Erro ao limpar NICs órfãos do Azure:', error);
      throw error;
    }
  }

  /**
   * Força o desanexo de um disco que tem referência para uma VM inexistente
   * @param {string} diskName - Nome do disco
   * @returns {Promise<boolean>} - True se conseguiu forçar o desanexo
   */
  async forceDetachDisk(diskName) {
    try {
      logger.info(`Tentando forçar desanexo do disco: ${diskName}`);

      const currentDisk = await this.computeClient.disks.get(
        this.resourceGroupName,
        diskName
      );

      if (!currentDisk.managedBy) {
        logger.info(`Disco ${diskName} já está desanexado`);
        return true;
      }

      // Tentar atualizar o disco para forçar o desanexo
      // Isso geralmente funciona quando a VM não existe mais
      const diskUpdateParameters = {
        diskSizeGB: currentDisk.diskSizeGB // Manter o mesmo tamanho
      };

      await this.computeClient.disks.beginUpdateAndWait(
        this.resourceGroupName,
        diskName,
        diskUpdateParameters
      );

      logger.info(`✅ Disco ${diskName} foi forçadamente desanexado`);
      return true;

    } catch (error) {
      logger.error(`❌ Erro ao forçar desanexo do disco ${diskName}:`, error);
      return false;
    }
  }

  /**
   * Redimensiona um disco no Azure
   * @param {string} diskName - Nome do disco
   * @param {number} newSizeGB - Novo tamanho em GB
   * @returns {Promise<Object>} - Resultado da operação
   */
  async resizeDisk(diskName, newSizeGB) {
    try {
      this.validateResourceName(diskName, 'disk');
      logger.info(`Iniciando redimensionamento do disco: ${diskName} para ${newSizeGB}GB`);

      // Primeiro, obter as informações atuais do disco
      const currentDisk = await this.computeClient.disks.get(
        this.resourceGroupName,
        diskName
      );

      logger.info(`Disco atual: ${diskName}, tamanho: ${currentDisk.diskSizeGB}GB`);

      // Verificar se o novo tamanho é maior que o atual (Azure não permite reduzir)
      if (newSizeGB < currentDisk.diskSizeGB) {
        throw new Error(`Não é possível reduzir o tamanho do disco. Tamanho atual: ${currentDisk.diskSizeGB}GB, novo tamanho: ${newSizeGB}GB`);
      }

      // Se o tamanho é o mesmo, não há necessidade de redimensionar
      if (newSizeGB === currentDisk.diskSizeGB) {
        logger.info(`Disco ${diskName} já possui o tamanho ${newSizeGB}GB`);
        return { success: true, message: 'Disco já possui o tamanho especificado' };
      }

      // Verificar se o disco está anexado a uma VM
      let isAttached = false;
      let attachedVMName = null;
      
      if (currentDisk.managedBy) {
        // Extrair o nome da VM do resourceId
        const managedByParts = currentDisk.managedBy.split('/');
        attachedVMName = managedByParts[managedByParts.length - 1];
        
        try {
          // Tentar obter informações da VM para verificar se ela realmente existe
          const vmInfo = await this.computeClient.virtualMachines.get(
            this.resourceGroupName,
            attachedVMName
          );
          isAttached = true;
          logger.info(`Disco está anexado à VM: ${attachedVMName}`);
        } catch (vmError) {
          // Se a VM não existe mais, o disco não está realmente anexado
          if (vmError.statusCode === 404 || vmError.code === 'ResourceNotFound') {
            logger.warn(`VM ${attachedVMName} não encontrada, tentando forçar desanexo do disco`);
            
            // Tentar forçar o desanexo
            const detachSuccess = await this.forceDetachDisk(diskName);
            if (detachSuccess) {
              isAttached = false;
              logger.info(`✅ Disco ${diskName} foi forçadamente desanexado da VM inexistente`);
            } else {
              logger.error(`❌ Falha ao forçar desanexo do disco ${diskName}`);
              isAttached = true; // Manter como anexado se não conseguiu desanexar
            }
          } else {
            logger.error(`Erro ao verificar VM ${attachedVMName}:`, vmError);
            // Em caso de erro diferente de 404, assumir que está anexado por segurança
            isAttached = true;
          }
        }
      }
      
      if (isAttached) {
        throw new Error(`O disco ${diskName} está anexado à VM ${attachedVMName}. Desligue e delete a VM antes de redimensionar o disco.`);
      }

      // Parâmetros para o redimensionamento
      const diskUpdateParameters = {
        diskSizeGB: newSizeGB
      };

      logger.info(`Redimensionando disco ${diskName} de ${currentDisk.diskSizeGB}GB para ${newSizeGB}GB...`);

      // Executar o redimensionamento
      const result = await this.computeClient.disks.beginUpdateAndWait(
        this.resourceGroupName,
        diskName,
        diskUpdateParameters
      );

      logger.info(`✅ Disco ${diskName} redimensionado com sucesso para ${newSizeGB}GB`);

      return {
        success: true,
        diskName: diskName,
        previousSizeGB: currentDisk.diskSizeGB,
        newSizeGB: newSizeGB,
        azureResult: result
      };

    } catch (error) {
      logger.error(`❌ Erro ao redimensionar disco ${diskName}:`, error);
      throw error;
    }
  }


}

module.exports = new AzureService();
const { prisma } = require('../database');
const azureService = require('./azureService');
const winston = require('winston');

// Logger específico para anti-mineração
const logger = winston.createLogger({
  level: 'info',
  format: winston.format.combine(
    winston.format.timestamp(),
    winston.format.json()
  ),
  transports: [
    new winston.transports.Console(),
    new winston.transports.File({ filename: 'anti-mining.log' })
  ]
});

class AntiMiningService {
  constructor() {
    // Palavras-chave para detectar mineração
    this.miningKeywords = [
      'mineração', 'mineracao', 'mining', 'miner', 'minerar',
      'nicehash', 'ethereum', 'bitcoin', 'crypto', 'cryptocurrency',
      'hashrate', 'gpu mining', 'cpu mining', 'pool mining',
      'blockchain', 'proof of work', 'pow', 'asic', 'rig'
    ];
  }

  // Detectar atividades de mineração em mensagens
  detectMiningActivity(messageContent, embeds = []) {
    try {
      const content = messageContent.toLowerCase();
      
      // Verificar palavras-chave no conteúdo da mensagem
      const hasKeywords = this.miningKeywords.some(keyword => 
        content.includes(keyword.toLowerCase())
      );
      
      // Verificar embeds para padrões específicos
      const hasMiningEmbed = embeds.some(embed => {
        const title = (embed.title || '').toLowerCase();
        const description = (embed.description || '').toLowerCase();
        
        return this.miningKeywords.some(keyword => 
          title.includes(keyword) || description.includes(keyword)
        );
      });
      
      return hasKeywords || hasMiningEmbed;
    } catch (error) {
      logger.error('Erro ao detectar atividade de mineração:', error);
      return false;
    }
  }

  // Extrair IP de embeds
  extractIPFromEmbeds(embeds) {
    try {
      for (const embed of embeds) {
        // Procurar por campos que contenham IP
        if (embed.fields) {
          for (const field of embed.fields) {
            const fieldValue = field.value || '';
            const ipMatch = fieldValue.match(/\b(?:[0-9]{1,3}\.){3}[0-9]{1,3}\b/);
            if (ipMatch) {
              return ipMatch[0];
            }
          }
        }
        
        // Procurar no título e descrição
        const title = embed.title || '';
        const description = embed.description || '';
        
        const titleMatch = title.match(/\b(?:[0-9]{1,3}\.){3}[0-9]{1,3}\b/);
        if (titleMatch) {
          return titleMatch[0];
        }
        
        const descMatch = description.match(/\b(?:[0-9]{1,3}\.){3}[0-9]{1,3}\b/);
        if (descMatch) {
          return descMatch[0];
        }
      }
      
      return null;
    } catch (error) {
      logger.error('Erro ao extrair IP de embeds:', error);
      return null;
    }
  }

  // Executar ações punitivas
  async executePunishment(ip, userId, guildId, channelId, messageId, client) {
    const executionId = `exec_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
    
    try {
      logger.info(`[${executionId}] Iniciando sistema de mineração - Sequência de ações punitivas para IP: ${ip}`);
      
      // ETAPA 1: Obter o IP da VM (já fornecido como parâmetro)
      await this.logAuditAction({
        executionId,
        step: 1,
        action: 'IP_OBTAINED',
        details: { ip },
        timestamp: new Date()
      });
      logger.info(`[${executionId}] Etapa 1/8: IP da VM obtido: ${ip}`);
      
      // ETAPA 2: Localizar a máquina correspondente no Azure
      logger.info(`[${executionId}] Etapa 2/8: Localizando máquina no Azure...`);
      const vm = await azureService.findVMByIP(ip);
      
      if (!vm) {
        const error = `Nenhuma VM encontrada com IP: ${ip}`;
        logger.error(`[${executionId}] FALHA na Etapa 2/8: ${error}`);
        await this.logAuditAction({
          executionId,
          step: 2,
          action: 'VM_NOT_FOUND',
          error,
          timestamp: new Date()
        });
        return {
          success: false,
          reason: 'VM não encontrada no Azure',
          ip: ip,
          executionId
        };
      }
      
      await this.logAuditAction({
        executionId,
        step: 2,
        action: 'VM_LOCATED',
        details: { vmName: vm.name, ip },
        timestamp: new Date()
      });
      logger.info(`[${executionId}] Etapa 2/8: VM localizada no Azure: ${vm.name}`);
      
      // ETAPA 3: Identificar o disco anexado à máquina
      logger.info(`[${executionId}] Etapa 3/8: Identificando disco anexado...`);
      const diskName = vm.storageProfile?.osDisk?.name;
      
      if (!diskName) {
        const error = `Disco não identificado para VM: ${vm.name}`;
        logger.error(`[${executionId}] FALHA na Etapa 3/8: ${error}`);
        await this.logAuditAction({
          executionId,
          step: 3,
          action: 'DISK_NOT_IDENTIFIED',
          error,
          details: { vmName: vm.name },
          timestamp: new Date()
        });
        return {
          success: false,
          reason: 'Disco não identificado na VM',
          vmName: vm.name,
          ip: ip,
          executionId
        };
      }
      
      await this.logAuditAction({
        executionId,
        step: 3,
        action: 'DISK_IDENTIFIED',
        details: { diskName, vmName: vm.name },
        timestamp: new Date()
      });
      logger.info(`[${executionId}] Etapa 3/8: Disco identificado: ${diskName}`);
      
      // ETAPA 4: Consultar o disco no banco de dados para recuperar o proprietário
      logger.info(`[${executionId}] Etapa 4/8: Consultando proprietário no banco de dados...`);
      const disk = await prisma.disk.findFirst({
        where: {
          name: diskName
        },
        include: {
          user: true
        }
      });

      if (!disk || !disk.user) {
        const error = `Disco ou proprietário não encontrado no banco: ${diskName}`;
        logger.error(`[${executionId}] FALHA na Etapa 4/8: ${error}`);
        await this.logAuditAction({
          executionId,
          step: 4,
          action: 'OWNER_NOT_FOUND',
          error,
          details: { diskName, vmName: vm.name },
          timestamp: new Date()
        });
        return {
          success: false,
          reason: 'Proprietário não encontrado no banco de dados',
          vmName: vm.name,
          diskName: diskName,
          ip: ip,
          executionId
        };
      }
      
      const diskOwner = disk.user;
      await this.logAuditAction({
        executionId,
        step: 4,
        action: 'OWNER_RETRIEVED',
        details: { 
          diskName, 
          ownerId: diskOwner.discordId, 
          ownerName: diskOwner.name 
        },
        timestamp: new Date()
      });
      logger.info(`[${executionId}] Etapa 4/8: Proprietário encontrado: ${diskOwner.discordId} (${diskOwner.name})`);
      
      // ETAPA 5: Enviar uma mensagem privada ao proprietário
      logger.info(`[${executionId}] Etapa 5/8: Enviando mensagem privada ao proprietário...`);
      let dmSent = false;
      let dmError = null;
      
      if (client) {
        try {
          dmSent = await this.sendWarningDM(client, diskOwner.discordId, {
            vmName: vm.name,
            diskName: diskName,
            ip: ip,
            executionId
          });
          
          if (dmSent) {
            await this.logAuditAction({
              executionId,
              step: 5,
              action: 'DM_SENT',
              details: { 
                recipientId: diskOwner.discordId,
                vmName: vm.name,
                diskName
              },
              timestamp: new Date()
            });
            logger.info(`[${executionId}] Etapa 5/8: DM enviada com sucesso para ${diskOwner.discordId}`);
          } else {
            throw new Error('Falha no envio da DM');
          }
        } catch (error) {
          dmError = error.message;
          logger.error(`[${executionId}] FALHA na Etapa 5/8: Erro ao enviar DM: ${dmError}`);
          await this.logAuditAction({
            executionId,
            step: 5,
            action: 'DM_FAILED',
            error: dmError,
            details: { recipientId: diskOwner.discordId },
            timestamp: new Date()
          });
        }
      } else {
        dmError = 'Cliente Discord não fornecido';
        logger.warn(`[${executionId}] AVISO na Etapa 5/8: ${dmError}`);
        await this.logAuditAction({
          executionId,
          step: 5,
          action: 'DM_SKIPPED',
          error: dmError,
          timestamp: new Date()
        });
      }
      
      // ETAPA 6: Remover o disco do banco de dados
      logger.info(`[${executionId}] Etapa 6/8: Removendo disco do banco de dados...`);
      try {
        await prisma.disk.delete({
          where: { id: disk.id }
        });
        
        await this.logAuditAction({
          executionId,
          step: 6,
          action: 'DISK_REMOVED_FROM_DB',
          details: { 
            diskId: disk.id,
            diskName,
            previousOwnerId: diskOwner.discordId
          },
          timestamp: new Date()
        });
        logger.info(`[${executionId}] Etapa 6/8: Disco ${diskName} removido do banco de dados`);
      } catch (error) {
        logger.error(`[${executionId}] FALHA na Etapa 6/8: Erro ao remover disco do banco:`, error);
        await this.logAuditAction({
          executionId,
          step: 6,
          action: 'DISK_REMOVAL_FAILED',
          error: error.message,
          details: { diskId: disk.id, diskName },
          timestamp: new Date()
        });
        // Continuar mesmo se a remoção do banco falhar
      }
      
      // ETAPA 7: Excluir a máquina virtual
      logger.info(`[${executionId}] Etapa 7/8: Excluindo máquina virtual do Azure...`);
      try {
        await azureService.deleteVirtualMachine(vm.name);
        await this.logAuditAction({
          executionId,
          step: 7,
          action: 'VM_DELETED',
          details: { vmName: vm.name, ip },
          timestamp: new Date()
        });
        logger.info(`[${executionId}] Etapa 7/8: VM ${vm.name} excluída do Azure`);
      } catch (error) {
        logger.error(`[${executionId}] FALHA na Etapa 7/8: Erro ao excluir VM:`, error);
        await this.logAuditAction({
          executionId,
          step: 7,
          action: 'VM_DELETION_FAILED',
          error: error.message,
          details: { vmName: vm.name },
          timestamp: new Date()
        });
        // Continuar mesmo se a exclusão da VM falhar
      }
      
      // ETAPA 8: Confirmar o envio do aviso no privado
      logger.info(`[${executionId}] Etapa 8/8: Confirmando status final...`);
      const finalStatus = {
        success: true,
        executionId,
        vmName: vm.name,
        diskName: diskName,
        diskOwner: diskOwner,
        ip: ip,
        dmSent: dmSent,
        dmError: dmError,
        completedSteps: 8,
        timestamp: new Date()
      };
      
      await this.logAuditAction({
        executionId,
        step: 8,
        action: 'EXECUTION_COMPLETED',
        details: finalStatus,
        timestamp: new Date()
      });
      
      logger.info(`[${executionId}] Etapa 8/8: Sistema de mineração executado com sucesso`);
      logger.info(`[${executionId}] RESUMO FINAL:`);
      logger.info(`[${executionId}] - VM: ${vm.name} (${ip})`);
      logger.info(`[${executionId}] - Disco: ${diskName}`);
      logger.info(`[${executionId}] - Proprietário: ${diskOwner.discordId}`);
      logger.info(`[${executionId}] - DM Enviada: ${dmSent ? 'Sim' : 'Não' + (dmError ? ` (${dmError})` : '')}`);
      
      return finalStatus;
      
    } catch (error) {
      logger.error(`[${executionId}] ERRO CRÍTICO no sistema de mineração:`, error);
      await this.logAuditAction({
        executionId,
        action: 'EXECUTION_FAILED',
        error: error.message,
        stack: error.stack,
        timestamp: new Date()
      });
      throw error;
    }
  }

  // Enviar DM para usuário infrator
  async sendWarningDM(client, userId, details) {
    try {
      const { EmbedBuilder } = require('discord.js');
      const user = await client.users.fetch(userId);
      
      const warningEmbed = new EmbedBuilder()
        .setTitle('<:xsAlert:1407828867514896525> Sua assinatura foi desabilitada.')
        .setDescription('Sua assinatura foi desabilitada devido à detecção de atividade suspeita.')
        .setColor('#ff6b35')
        .addFields(
          {
            name: '<:PC:1383102267187658813> Máquina',
            value: details.vmName,
            inline: true
          },
          {
            name: '<:Disk:1383102097867669617> Disco',
            value: details.diskName,
            inline: true
          },
          {
            name: '<:IP:1383102226251382924> IP',
            value: details.ip,
            inline: true
          },
          {
            name: '<:wPlan:1384551044779999262> Data/Hora',
            value: `<t:${Math.floor(Date.now() / 1000)}:F>`,
            inline: false
          },
          {
            name: '<:Temp:1383102320094740562> Suporte',
            value: 'Para mais informações ou para contestar esta ação, entre em contato com a administração fornecendo o ID de execução acima.',
            inline: false
          }
        )
        .setTimestamp()
      
      await user.send({ embeds: [warningEmbed] });
      logger.info(`DM de aviso enviada para usuário: ${userId} [${details.executionId}]`);
      
      return true;
    } catch (error) {
      logger.error(`Erro ao enviar DM para usuário ${userId} [${details.executionId || 'N/A'}]:`, error);
      return false;
    }
  }

  // Registrar log de auditoria
  async logAuditAction(actionData) {
    try {
      // Log no arquivo
      logger.info('AUDIT_LOG', actionData);
      
      // Aqui você pode adicionar persistência em banco de dados se necessário
      // Por exemplo, criar uma tabela de auditoria
      
      return true;
    } catch (error) {
      logger.error('Erro ao registrar log de auditoria:', error);
      return false;
    }
  }

  // Função para teste manual do sistema de mineração
  async executeManualPunishment(ip, client = null) {
    try {
      logger.info(`Iniciando execução manual do sistema de mineração para IP: ${ip}`);
      
      const result = await this.executePunishment(
        ip,
        'MANUAL_EXECUTION', // userId
        'MANUAL_EXECUTION', // guildId
        'MANUAL_EXECUTION', // channelId
        'MANUAL_EXECUTION', // messageId
        client
      );
      
      if (result.success) {
        logger.info(`Execução manual concluída com sucesso [${result.executionId}]`);
        console.log('\n=== RESULTADO DA EXECUÇÃO MANUAL ===');
        console.log(`ID de Execução: ${result.executionId}`);
        console.log(`VM Removida: ${result.vmName}`);
        console.log(`Disco: ${result.diskName}`);
        console.log(`Proprietário: ${result.diskOwner.discordId} (${result.diskOwner.name})`);
        console.log(`DM Enviada: ${result.dmSent ? 'Sim' : 'Não'}`);
        if (result.dmError) {
          console.log(`Erro na DM: ${result.dmError}`);
        }
        console.log(`Timestamp: ${result.timestamp}`);
        console.log('=====================================\n');
      } else {
        logger.error(`Execução manual falhou: ${result.reason} [${result.executionId || 'N/A'}]`);
        console.log('\n=== FALHA NA EXECUÇÃO MANUAL ===');
        console.log(`Motivo: ${result.reason}`);
        console.log(`IP: ${result.ip}`);
        if (result.executionId) {
          console.log(`ID de Execução: ${result.executionId}`);
        }
        console.log('=================================\n');
      }
      
      return result;
    } catch (error) {
      logger.error('Erro na execução manual:', error);
      console.log('\n=== ERRO NA EXECUÇÃO MANUAL ===');
      console.log(`Erro: ${error.message}`);
      console.log('================================\n');
      throw error;
    }
  }
}

module.exports = new AntiMiningService();
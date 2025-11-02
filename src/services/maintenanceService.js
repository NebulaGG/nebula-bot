const cron = require('node-cron');
const azureService = require('./azureService');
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
    new winston.transports.File({ filename: 'maintenance.log' })
  ]
});

class MaintenanceService {
  constructor() {
    this.jobs = [];
  }

  // Inicializar todos os cron jobs
  start() {
    logger.info('Iniciando serviço de manutenção automática');
    
    // Manutenção às 05:00
    const job1 = cron.schedule('0 5 * * *', async () => {
      await this.performMaintenance('05:00');
    }, {
      scheduled: true,
      timezone: 'America/Sao_Paulo'
    });

    // Limpeza de recursos órfãos do Azure a cada 2 horas
    const job2 = cron.schedule('0 */2 * * *', async () => {
      try {
        logger.info('🧹 Executando limpeza automática de recursos órfãos do Azure');
        const results = await azureService.cleanupOrphanedAzureResources();
        
        const totalCleaned = results.orphanedVMs.length + results.orphanedDisks.length + 
                            results.orphanedPublicIPs.length + results.orphanedNICs.length;
        
        if (totalCleaned > 0) {
          logger.info(`🎯 Limpeza automática concluída: ${totalCleaned} recursos órfãos removidos do Azure`);
          logger.info(`   - VMs: ${results.orphanedVMs.length}`);
          logger.info(`   - Discos: ${results.orphanedDisks.length}`);
          logger.info(`   - IPs Públicos: ${results.orphanedPublicIPs.length}`);
          logger.info(`   - NICs: ${results.orphanedNICs.length}`);
        } else {
          logger.info('✅ Nenhum recurso órfão encontrado no Azure');
        }
        
        if (results.errors.length > 0) {
          logger.warn(`⚠️ Erros durante limpeza: ${results.errors.length}`);
          results.errors.forEach(error => {
            logger.error(`   - ${error.type}: ${error.error}`);
          });
        }
      } catch (error) {
        logger.error('❌ Erro na limpeza automática de recursos órfãos do Azure:', error);
      }
    }, {
      scheduled: true,
      timezone: 'America/Sao_Paulo'
    });

    // Manutenção às 00:00
    const job3 = cron.schedule('0 0 * * *', async () => {
      await this.performMaintenance('00:00');
    }, {
      scheduled: true,
      timezone: 'America/Sao_Paulo'
    });

    // Verificação de discos expirados a cada 6 horas
    const job4 = cron.schedule('0 */6 * * *', async () => {
      try {
        logger.info('Iniciando verificação de discos expirados...');
        await this.checkExpiredDisks();
        logger.info('Verificação de discos expirados concluída.');
      } catch (error) {
        logger.error('Erro na verificação de discos expirados:', error);
      }
    }, {
      scheduled: true,
      timezone: 'America/Sao_Paulo'
    });

    // Limpeza geral a cada 24 horas (meia-noite)
    const job5 = cron.schedule('0 0 * * *', async () => {
      try {
        logger.info('Iniciando limpeza geral diária...');
        await this.dailyCleanup();
        logger.info('Limpeza geral diária concluída.');
      } catch (error) {
        logger.error('Erro na limpeza geral diária:', error);
      }
    }, {
      scheduled: true,
      timezone: 'America/Sao_Paulo'
    });

    // Limpeza de recursos órfãos do Azure a cada 2 horas
    const job6 = cron.schedule('0 */2 * * *', async () => {
      try {
        logger.info('🧹 Executando limpeza automática de recursos órfãos do Azure');
        const results = await azureService.cleanupOrphanedAzureResources();
        
        const totalCleaned = results.orphanedVMs.length + results.orphanedDisks.length + 
                            results.orphanedPublicIPs.length + results.orphanedNICs.length;
        
        if (totalCleaned > 0) {
          logger.info(`🎯 Limpeza automática concluída: ${totalCleaned} recursos órfãos removidos do Azure`);
          logger.info(`   - VMs: ${results.orphanedVMs.length}`);
          logger.info(`   - Discos: ${results.orphanedDisks.length}`);
          logger.info(`   - IPs Públicos: ${results.orphanedPublicIPs.length}`);
          logger.info(`   - NICs: ${results.orphanedNICs.length}`);
        } else {
          logger.info('✅ Nenhum recurso órfão encontrado no Azure');
        }
        
        if (results.errors.length > 0) {
          logger.warn(`⚠️ Erros durante limpeza: ${results.errors.length}`);
          results.errors.forEach(error => {
            logger.error(`   - ${error.type}: ${error.error}`);
          });
        }
      } catch (error) {
        logger.error('❌ Erro na limpeza automática de recursos órfãos do Azure:', error);
      }
    }, {
      scheduled: true,
      timezone: 'America/Sao_Paulo'
    });

    this.jobs = [job1, job2, job3, job4, job5, job6];
    logger.info('Cron jobs de manutenção configurados:');
    logger.info('  - Manutenção geral: 05:00 e 00:00');
    logger.info('  - Limpeza de recursos órfãos do Azure: a cada 2 horas');
    logger.info('  - Verificação de discos expirados: a cada 6 horas');
    logger.info('  - Limpeza geral diária: a cada 24 horas');
  }

  // Parar todos os cron jobs
  stop() {
    logger.info('Parando serviço de manutenção automática');
    this.jobs.forEach(job => job.destroy());
    this.jobs = [];
  }

  // Executar manutenção
  async performMaintenance(time) {
    const startTime = new Date();
    logger.info(`Iniciando manutenção automática às ${time}`);

    try {
      // Registrar início da manutenção
      const maintenanceLog = await prisma.maintenanceLog.create({
        data: {
          action: 'DELETE_VMS',
          description: `Manutenção automática às ${time} - Deletando todas as VMs`
        }
      });

      // Deletar todas as VMs no Azure
      await azureService.deleteAllVirtualMachines();

      // Limpar recursos órfãos do Azure
      const cleanupResults = await azureService.cleanupOrphanedAzureResources();
      logger.info('Recursos órfãos limpos:', {
        vms: cleanupResults.orphanedVMs.length,
        disks: cleanupResults.orphanedDisks.length,
        ips: cleanupResults.orphanedPublicIPs.length,
        nics: cleanupResults.orphanedNICs.length
      });

      // Limpar discos expirados
      const expiredDisks = await prisma.disk.updateMany({
        where: {
          validUntil: {
            lt: new Date()
          },
          isActive: true
        },
        data: {
          isActive: false
        }
      });

      const endTime = new Date();
      const duration = endTime - startTime;

      // Atualizar log de manutenção
      await prisma.maintenanceLog.update({
        where: { id: maintenanceLog.id },
        data: {
          success: true,
          description: `Manutenção concluída em ${duration}ms. ${expiredDisks.count} discos expirados desativados.`
        }
      });

      logger.info(`Manutenção às ${time} concluída com sucesso em ${duration}ms`);
      logger.info(`- ${expiredDisks.count} discos expirados desativados`);

    } catch (error) {
      logger.error(`Erro durante manutenção às ${time}:`, error);
      
      // Registrar erro no log
      await prisma.maintenanceLog.create({
        data: {
          action: 'DELETE_VMS',
          description: `Erro na manutenção às ${time}`,
          success: false,
          errorMsg: error.message
        }
      });
    }
  }

  // Verificar discos expirados
  async checkExpiredDisks() {
    try {
      logger.info('Iniciando verificação de discos expirados...');
      
      const expiredDisks = await prisma.disk.findMany({
        where: {
          validUntil: {
            lt: new Date()
          },
          isActive: true
        },
        include: {
          user: true
        }
      });
      
      if (expiredDisks.length === 0) {
        logger.info('Nenhum disco expirado encontrado.');
        return;
      }
      
      logger.info(`Encontrados ${expiredDisks.length} discos expirados.`);
      
      for (const disk of expiredDisks) {
        try {
          // Desativar disco
          await prisma.disk.update({
            where: { id: disk.id },
            data: {
              isActive: false,
              userId: null
            }
          });
          
          logger.info(`Disco expirado ${disk.name} desativado.`);
        } catch (error) {
          logger.error(`Erro ao processar disco expirado ${disk.name}:`, error);
        }
      }
      
      // Registrar log de manutenção
      await prisma.maintenanceLog.create({
        data: {
          action: 'CHECK_EXPIRED_DISKS',
          description: `${expiredDisks.length} discos expirados processados`,
          success: true
        }
      });
      
    } catch (error) {
      logger.error('Erro na verificação de discos expirados:', error);
      
      await prisma.maintenanceLog.create({
        data: {
          action: 'CHECK_EXPIRED_DISKS',
          description: 'Erro na verificação de discos expirados',
          success: false,
          errorMsg: error.message
        }
      });
      
      throw error;
    }
  }

  // Limpeza geral diária
  async dailyCleanup() {
    try {
      logger.info('Iniciando limpeza geral diária...');
      
      // 1. Deletar todas as VMs do Azure
      await azureService.deleteAllVirtualMachines();
      logger.info('Todas as VMs foram deletadas do Azure.');
      
      // 2. Limpar recursos órfãos
      const cleanupResults = await azureService.cleanupOrphanedAzureResources();
      logger.info('Recursos órfãos limpos:', {
        vms: cleanupResults.orphanedVMs.length,
        disks: cleanupResults.orphanedDisks.length,
        ips: cleanupResults.orphanedPublicIPs.length,
        nics: cleanupResults.orphanedNICs.length
      });
      
      // 3. Verificar discos expirados
      await this.checkExpiredDisks();
      
      // Registrar log de manutenção
      await prisma.maintenanceLog.create({
        data: {
          action: 'DAILY_CLEANUP',
          description: 'Limpeza geral diária concluída',
          success: true
        }
      });
      
    } catch (error) {
      logger.error('Erro na limpeza geral diária:', error);
      
      await prisma.maintenanceLog.create({
        data: {
          action: 'DAILY_CLEANUP',
          description: 'Erro na limpeza geral diária',
          success: false,
          errorMsg: error.message
        }
      });
      
      throw error;
    }
  }

  // Executar manutenção manual
  async runManualMaintenance(reason = 'Manutenção manual') {
    logger.info('Executando manutenção manual');
    
    try {
      const maintenanceLog = await prisma.maintenanceLog.create({
        data: {
          action: 'MANUAL_DELETE_VMS',
          description: reason
        }
      });

      await azureService.deleteAllVirtualMachines();

      await prisma.maintenanceLog.update({
        where: { id: maintenanceLog.id },
        data: {
          success: true,
          description: `${reason} - Concluída com sucesso`
        }
      });

      logger.info('Manutenção manual concluída com sucesso');
      return true;

    } catch (error) {
      logger.error('Erro na manutenção manual:', error);
      
      await prisma.maintenanceLog.create({
        data: {
          action: 'MANUAL_DELETE_VMS',
          description: reason,
          success: false,
          errorMsg: error.message
        }
      });
      
      throw error;
    }
  }



  // Obter logs de manutenção
  async getMaintenanceLogs(limit = 10) {
    return await prisma.maintenanceLog.findMany({
      orderBy: {
        executedAt: 'desc'
      },
      take: limit
    });
  }

  // Verificar próxima manutenção
  getNextMaintenanceTime() {
    const now = new Date();
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    
    const maintenanceTimes = [
      new Date(today.getTime() + 5 * 60 * 60 * 1000), // 05:00
      new Date(today.getTime() + 24 * 60 * 60 * 1000) // 00:00 do próximo dia
    ];

    // Encontrar a próxima manutenção
    for (const time of maintenanceTimes) {
      if (time > now) {
        return time;
      }
    }

    // Se passou de todas hoje, a próxima é às 05:00 de amanhã
    return new Date(today.getTime() + 29 * 60 * 60 * 1000); // 05:00 do próximo dia
  }
}

module.exports = new MaintenanceService();
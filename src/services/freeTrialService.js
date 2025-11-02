const { prisma } = require('../database');
const azureService = require('./azureService');
const { EmbedBuilder } = require('discord.js');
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
        new winston.transports.File({ filename: 'free-trial.log' })
    ]
});

class FreeTrialService {
    constructor() {
        this.MAX_SIMULTANEOUS_TRIALS = 5;
        this.TRIAL_DURATION_MINUTES = 30;
        this.cleanupInterval = null;
        
        // Iniciar sistema de limpeza automática
        this.startCleanupScheduler();
    }

    /**
     * Verifica se o usuário pode solicitar um Free Trial
     * @param {string} discordId - ID do usuário no Discord
     * @returns {Object} - { canRequest: boolean, reason?: string }
     */
    async canUserRequestTrial(discordId) {
        try {
            // 1. Verificar se o usuário já usou o Free Trial
            const existingTrial = await prisma.freeTrial.findUnique({
                where: { discordId }
            });

            if (existingTrial) {
                return {
                    canRequest: false,
                    reason: 'Você já utilizou seu Free Trial. Cada usuário tem direito a apenas um teste gratuito.'
                };
            }

            // 2. Verificar se o usuário já possui um disco ativo
            const user = await prisma.user.findUnique({
                where: { discordId },
                include: {
                    disks: {
                        where: {
                            isActive: true,
                            validUntil: {
                                gte: new Date()
                            }
                        }
                    }
                }
            });

            if (user && user.disks.length > 0) {
                return {
                    canRequest: false,
                    reason: 'Você já possui um disco ativo. Não é possível solicitar Free Trial enquanto tiver recursos ativos.'
                };
            }

            // 3. Verificar limite de instâncias simultâneas
            const activeTrials = await prisma.freeTrial.count({
                where: {
                    isActive: true,
                    expiresAt: {
                        gte: new Date()
                    }
                }
            });

            if (activeTrials >= this.MAX_SIMULTANEOUS_TRIALS) {
                return {
                    canRequest: false,
                    reason: `Limite de ${this.MAX_SIMULTANEOUS_TRIALS} Free Trials simultâneos atingido. Tente novamente em alguns minutos.`
                };
            }

            return { canRequest: true };

        } catch (error) {
            logger.error('Erro ao verificar elegibilidade para Free Trial:', error);
            return {
                canRequest: false,
                reason: 'Erro interno ao verificar elegibilidade. Tente novamente.'
            };
        }
    }

    /**
     * Cria um Free Trial para o usuário
     * @param {string} discordId - ID do usuário no Discord
     * @param {string} username - Nome do usuário
     * @returns {Object} - { success: boolean, trial?: Object, error?: string }
     */
    async createFreeTrial(discordId, username) {
        try {
            logger.info(`Iniciando criação de Free Trial para usuário ${discordId} (${username})`);

            // Verificar elegibilidade novamente
            const eligibility = await this.canUserRequestTrial(discordId);
            if (!eligibility.canRequest) {
                return {
                    success: false,
                    error: eligibility.reason
                };
            }

            // Calcular data de expiração (30 minutos a partir de agora)
            const expiresAt = new Date();
            expiresAt.setMinutes(expiresAt.getMinutes() + this.TRIAL_DURATION_MINUTES);

            // Criar registro do Free Trial no banco ANTES de criar o disco
            const trial = await prisma.freeTrial.create({
                data: {
                    discordId,
                    expiresAt,
                    isActive: true
                }
            });

            logger.info(`Free Trial registrado no banco: ${trial.id}`);

            // Criar ou encontrar usuário
            const user = await prisma.user.upsert({
                where: { discordId },
                update: {},
                create: { discordId }
            });

            // Gerar nome único para o disco
            const diskName = `freetrial-${username.toLowerCase().replace(/[^a-z0-9]/g, '')}-${Date.now()}`;
            
            try {
                // Criar disco no Azure
                logger.info(`Criando disco no Azure: ${diskName}`);
                const azureDisk = await azureService.createDiskFromSnapshot(diskName, 30);

                // Criar registro do disco no banco
                const disk = await prisma.disk.create({
                    data: {
                        name: diskName,
                        azureDiskId: azureDisk.id,
                        userId: user.id,
                        validUntil: expiresAt,
                        isActive: true,
                        vCpus: 4,
                        sizeGB: 256
                    }
                });

                // Atualizar o Free Trial com o ID do disco
                await prisma.freeTrial.update({
                    where: { id: trial.id },
                    data: { diskId: disk.id }
                });

                logger.info(`Free Trial criado com sucesso: ${trial.id}, Disco: ${disk.id}`);

                return {
                    success: true,
                    trial: {
                        ...trial,
                        diskId: disk.id,
                        diskName: disk.name,
                        expiresAt
                    }
                };

            } catch (azureError) {
                logger.error('Erro ao criar disco no Azure:', azureError);
                
                // Remover o registro do Free Trial se a criação do disco falhou
                await prisma.freeTrial.delete({
                    where: { id: trial.id }
                });

                return {
                    success: false,
                    error: 'Erro ao criar recursos no Azure. Tente novamente em alguns minutos.'
                };
            }

        } catch (error) {
            logger.error('Erro ao criar Free Trial:', error);
            return {
                success: false,
                error: 'Erro interno ao criar Free Trial. Tente novamente.'
            };
        }
    }

    /**
     * Limpa Free Trials expirados
     */
    async cleanupExpiredTrials() {
        try {
            logger.info('Iniciando limpeza de Free Trials expirados');

            // Buscar Free Trials expirados
            const expiredTrials = await prisma.freeTrial.findMany({
                where: {
                    isActive: true,
                    expiresAt: {
                        lt: new Date()
                    }
                },
                include: {
                    vms: {
                        where: {
                            status: 'active'
                        }
                    }
                }
            });

            logger.info(`Encontrados ${expiredTrials.length} Free Trials expirados`);

            for (const trial of expiredTrials) {
                try {
                    await this.cleanupSingleTrial(trial);
                } catch (error) {
                    logger.error(`Erro ao limpar Free Trial ${trial.id}:`, error);
                }
            }

            logger.info('Limpeza de Free Trials concluída');

        } catch (error) {
            logger.error('Erro durante limpeza de Free Trials:', error);
        }
    }

    /**
     * Força limpeza imediata de um Free Trial específico
     * @param {string} freeTrialId - ID do Free Trial
     */
    async forceCleanupFreeTrial(freeTrialId) {
        try {
            const trial = await prisma.freeTrial.findUnique({
                where: { id: freeTrialId },
                include: {
                    vms: {
                        where: {
                            status: 'active'
                        }
                    }
                }
            });

            if (!trial) {
                logger.warn(`Free Trial ${freeTrialId} não encontrado`);
                return false;
            }

            logger.info(`Forçando limpeza do Free Trial ${freeTrialId}`);
            await this.cleanupSingleTrial(trial);
            return true;
        } catch (error) {
            logger.error(`Erro ao forçar limpeza do Free Trial ${freeTrialId}:`, error);
            return false;
        }
    }

    /**
     * Limpa um único Free Trial
     * @param {Object} trial - Objeto do Free Trial
     */
    async cleanupSingleTrial(trial) {
        try {
            logger.info(`Limpando Free Trial expirado: ${trial.id}`);

            // Deletar VMs do Free Trial primeiro (usar as VMs incluídas ou buscar novamente)
            const vmsToDelete = trial.vms || await prisma.freeTrialVm.findMany({
                where: {
                    freeTrialId: trial.id,
                    status: 'active'
                }
            });

            for (const vm of vmsToDelete) {
                try {
                    if (vm.azureVmName) {
                        await azureService.deleteVirtualMachine(vm.azureVmName);
                        logger.info(`VM do Free Trial deletada do Azure: ${vm.azureVmName}`);
                    }
                    
                    // Marcar VM como deletada
                    await prisma.freeTrialVm.update({
                        where: { id: vm.id },
                        data: { 
                            status: 'deleted',
                            deletedAt: new Date()
                        }
                    });
                    logger.info(`VM do Free Trial marcada como deletada: ${vm.azureVmName}`);
                } catch (error) {
                    logger.error(`Erro ao deletar VM do Free Trial ${vm.azureVmName}:`, error);
                }
            }

            // Buscar e deletar disco associado se existir
            if (trial.diskId) {
                const disk = await prisma.disk.findUnique({
                    where: { id: trial.diskId },
                    include: {
                        user: true
                    }
                });

                if (disk) {
                    // Deletar disco do Azure
                    try {
                        if (disk.azureDiskId) {
                            const diskName = disk.azureDiskId.split('/').pop();
                            await azureService.computeClient.disks.beginDeleteAndWait(
                                azureService.resourceGroupName,
                                diskName
                            );
                            logger.info(`Disco deletado do Azure: ${diskName}`);
                        }
                    } catch (error) {
                        logger.error(`Erro ao deletar disco do Azure:`, error);
                    }

                    // Deletar registro do disco
                    await prisma.disk.delete({
                        where: { id: disk.id }
                    });
                    logger.info(`Registro do disco deletado: ${disk.id}`);
                }
            }

            // Marcar Free Trial como inativo
            await prisma.freeTrial.update({
                where: { id: trial.id },
                data: { isActive: false }
            });

            logger.info(`Free Trial ${trial.id} limpo com sucesso`);

        } catch (error) {
            logger.error(`Erro ao limpar Free Trial ${trial.id}:`, error);
            throw error;
        }
    }

    /**
     * Registra uma VM criada para um Free Trial
     * @param {string} freeTrialId - ID do Free Trial
     * @param {string} azureVmName - Nome da VM no Azure
     * @param {string} azureVmId - ID da VM no Azure (opcional)
     * @param {string} diskId - ID do disco associado (opcional)
     * @returns {Object} - VM registrada
     */
    async registerFreeTrialVM(freeTrialId, azureVmName, azureVmId = null, diskId = null) {
        try {
            const vm = await prisma.freeTrialVm.create({
                data: {
                    freeTrialId,
                    azureVmName,
                    azureVmId,
                    diskId,
                    status: 'active'
                }
            });

            logger.info(`VM do Free Trial registrada: ${azureVmName} (ID: ${vm.id})`);
            return vm;
        } catch (error) {
            logger.error(`Erro ao registrar VM do Free Trial ${azureVmName}:`, error);
            throw error;
        }
    }

    /**
     * Busca Free Trial ativo por Discord ID
     * @param {string} discordId - ID do usuário no Discord
     * @returns {Object|null} - Free Trial ativo ou null
     */
    async getActiveFreeTrialByDiscordId(discordId) {
        try {
            return await prisma.freeTrial.findFirst({
                where: {
                    discordId,
                    isActive: true,
                    expiresAt: {
                        gt: new Date()
                    }
                }
            });
        } catch (error) {
            logger.error(`Erro ao buscar Free Trial ativo para ${discordId}:`, error);
            return null;
        }
    }

    /**
     * Inicia o agendador de limpeza automática
     */
    startCleanupScheduler() {
        // Executar limpeza a cada 5 minutos
        this.cleanupInterval = setInterval(async () => {
            await this.cleanupExpiredTrials();
        }, 5 * 60 * 1000); // 5 minutos

        logger.info('Agendador de limpeza de Free Trials iniciado (execução a cada 5 minutos)');
    }

    /**
     * Para o agendador de limpeza automática
     */
    stopCleanupScheduler() {
        if (this.cleanupInterval) {
            clearInterval(this.cleanupInterval);
            this.cleanupInterval = null;
            logger.info('Agendador de limpeza de Free Trials parado');
        }
    }

    /**
     * Obtém estatísticas dos Free Trials
     * @returns {Object} - Estatísticas
     */
    async getTrialStats() {
        try {
            const [totalTrials, activeTrials, expiredTrials] = await Promise.all([
                prisma.freeTrial.count(),
                prisma.freeTrial.count({
                    where: {
                        isActive: true,
                        expiresAt: { gte: new Date() }
                    }
                }),
                prisma.freeTrial.count({
                    where: {
                        isActive: true,
                        expiresAt: { lt: new Date() }
                    }
                })
            ]);

            return {
                total: totalTrials,
                active: activeTrials,
                expired: expiredTrials,
                available: this.MAX_SIMULTANEOUS_TRIALS - activeTrials
            };
        } catch (error) {
            logger.error('Erro ao obter estatísticas de Free Trials:', error);
            return null;
        }
    }
}

module.exports = new FreeTrialService();
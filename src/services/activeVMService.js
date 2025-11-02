const { Client } = require('discord.js');
const azureService = require('./azureService');

class ActiveVMService {
    constructor() {
        this.client = null;
        this.interval = null;
        this.channelId = '1415942406553206864';
        this.guildId = process.env.DISCORD_GUILD_ID;
        this.updateIntervalMs = 5 * 60 * 60 * 1000; // 5 horas em milissegundos
    }

    /**
     * Inicializa o serviço
     * @param {Client} client - Cliente do Discord.js
     */
    async init(client) {
        this.client = client;
        console.log('[ActiveVMs] Serviço de contagem de discos anexados iniciado (mostrado como VMs)');
        
        // Fazer a primeira atualização após 15 segundos (dar tempo do bot conectar)
        setTimeout(() => {
            this.updateActiveVMCount();
        }, 15000);

        // Configurar intervalo de 5 horas
        this.interval = setInterval(() => {
            this.updateActiveVMCount();
        }, this.updateIntervalMs);

        console.log(`[ActiveVMs] Atualizações agendadas a cada 5 horas`);
    }

    /**
     * Atualiza o contador de VMs ativas no canal de voz
     */
    async updateActiveVMCount() {
        try {
            console.log('[ActiveVMs] Iniciando atualização do contador de discos...');

            // Buscar o servidor
            const guild = await this.client.guilds.fetch(this.guildId);
            if (!guild) {
                console.error('[ActiveVMs] Servidor não encontrado');
                return;
            }

            console.log(`[ActiveVMs] Servidor encontrado: ${guild.name} (${guild.id})`);

            // Buscar o canal de voz
            const channel = await guild.channels.fetch(this.channelId);
            if (!channel) {
                console.error('[ActiveVMs] Canal de voz não encontrado');
                return;
            }

            console.log(`[ActiveVMs] Canal encontrado: ${channel.name} (${channel.id})`);

            // Buscar discos ativos no Azure
            let totalDiskCount = 0;
            try {
                console.log('[ActiveVMs] Consultando discos no Azure...');
                const allDisks = await azureService.listAllDisks();
                
                if (allDisks && Array.isArray(allDisks)) {
                    // Contar todos os discos encontrados
                    totalDiskCount = allDisks.length;
                    
                    // Para debug, também mostrar quantos estão anexados
                    const attachedDisks = allDisks.filter(disk => {
                        return disk.managedBy !== null && disk.managedBy !== undefined;
                    });
                    
                    console.log(`[ActiveVMs] Total de discos encontrados: ${allDisks.length}`);
                    console.log(`[ActiveVMs] Discos anexados (para referência): ${attachedDisks.length}`);
                    
                    // Debug: listar alguns discos (máximo 5)
                    if (totalDiskCount > 0) {
                        const disksList = allDisks.slice(0, 5).map(disk => {
                            const isAttached = disk.managedBy !== null && disk.managedBy !== undefined;
                            const status = isAttached ? '(anexado)' : '(livre)';
                            return `${disk.name} ${status}`;
                        }).join(', ');
                        console.log(`[ActiveVMs] Exemplos de discos: ${disksList}`);
                    }
                } else {
                    console.log('[ActiveVMs] Nenhum disco encontrado ou erro na consulta');
                    totalDiskCount = 0;
                }
            } catch (azureError) {
                console.error('[ActiveVMs] Erro ao consultar discos no Azure:', azureError);
                totalDiskCount = 0; // Em caso de erro, mostrar 0
            }

            console.log(`[ActiveVMs] Total de discos para mostrar: ${totalDiskCount}`);

            // Criar novo nome do canal (mantém "VMs" no nome mesmo contando discos)
            const newChannelName = `🖥️ | ${totalDiskCount} Disks`;

            // Verificar se o nome já está correto para evitar requisições desnecessárias
            if (channel.name === newChannelName) {
                console.log('[ActiveVMs] Nome do canal já está atualizado');
                return;
            }

            // Verificar se o bot tem permissão para gerenciar o canal
            const botMember = await guild.members.fetch(this.client.user.id);
            if (!channel.permissionsFor(botMember).has('ManageChannels')) {
                console.error('[ActiveVMs] Bot não tem permissão para gerenciar canais');
                return;
            }

            // Atualizar nome do canal
            await channel.setName(newChannelName);
            console.log(`[ActiveVMs] ✅ Canal atualizado: "${newChannelName}"`);

            // Log detalhado
            console.log(`[ActiveVMs] Atualização concluída:
- Canal: ${channel.name}
- Total de discos: ${totalDiskCount}
- Próxima atualização: ${new Date(Date.now() + this.updateIntervalMs).toLocaleString('pt-BR')}`);

        } catch (error) {
            console.error('[ActiveVMs] Erro ao atualizar contador de discos:', error);
        }
    }

    /**
     * Força uma atualização manual (para comandos administrativos)
     */
    async forceUpdate() {
        console.log('[ActiveVMs] Atualização manual de discos anexados solicitada');
        await this.updateActiveVMCount();
    }

    /**
     * Para o serviço
     */
    stop() {
        if (this.interval) {
            clearInterval(this.interval);
            this.interval = null;
            console.log('[ActiveVMs] Serviço parado');
        }
    }

    /**
     * Obtém informações do status atual
     */
    getStatus() {
        return {
            isRunning: this.interval !== null,
            channelId: this.channelId,
            updateInterval: '5 horas',
            nextUpdate: this.interval ? new Date(Date.now() + this.updateIntervalMs).toLocaleString('pt-BR') : 'Não agendado'
        };
    }
}

module.exports = new ActiveVMService();
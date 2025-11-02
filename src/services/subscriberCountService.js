const { Client } = require('discord.js');

class SubscriberCountService {
    constructor() {
        this.client = null;
        this.interval = null;
        this.channelId = '1415941342550556682';
        this.roleId = '1363700458765553714';
        this.guildId = process.env.DISCORD_GUILD_ID;
        this.updateIntervalMs = 5 * 60 * 60 * 1000; // 5 horas em milissegundos
    }

    /**
     * Inicializa o serviço
     * @param {Client} client - Cliente do Discord.js
     */
    async init(client) {
        this.client = client;
        console.log('[SubscriberCount] Serviço de contagem de subscribers iniciado');
        
        // Fazer a primeira atualização após 10 segundos (dar tempo do bot conectar)
        setTimeout(() => {
            this.updateSubscriberCount();
        }, 10000);

        // Configurar intervalo de 5 horas
        this.interval = setInterval(() => {
            this.updateSubscriberCount();
        }, this.updateIntervalMs);

        console.log(`[SubscriberCount] Atualizações agendadas a cada 5 horas`);
    }

    /**
     * Atualiza o contador de subscribers no canal de voz
     */
    async updateSubscriberCount() {
        try {
            console.log('[SubscriberCount] Iniciando atualização do contador...');

            // Buscar o servidor
            const guild = await this.client.guilds.fetch(this.guildId);
            if (!guild) {
                console.error('[SubscriberCount] Servidor não encontrado');
                return;
            }

            console.log(`[SubscriberCount] Servidor encontrado: ${guild.name} (${guild.id})`);

            // Buscar todos os membros do servidor (força cache)
            await guild.members.fetch();
            console.log(`[SubscriberCount] Cache de membros atualizado. Total de membros: ${guild.memberCount}`);

            // Buscar o canal de voz
            const channel = await guild.channels.fetch(this.channelId);
            if (!channel) {
                console.error('[SubscriberCount] Canal de voz não encontrado');
                return;
            }

            console.log(`[SubscriberCount] Canal encontrado: ${channel.name} (${channel.id})`);

            // Buscar o cargo
            const role = await guild.roles.fetch(this.roleId);
            if (!role) {
                console.error('[SubscriberCount] Cargo não encontrado');
                return;
            }

            console.log(`[SubscriberCount] Cargo encontrado: ${role.name} (${role.id})`);

            // Contar membros com o cargo
            const membersWithRole = role.members.size;
            console.log(`[SubscriberCount] Membros com o cargo "${role.name}": ${membersWithRole}`);
            
            // Debug: listar alguns membros com o cargo (máximo 5)
            if (membersWithRole > 0) {
                const membersList = role.members.first(5).map(member => member.user.tag).join(', ');
                console.log(`[SubscriberCount] Exemplos de membros com cargo: ${membersList}`);
            } else {
                console.log(`[SubscriberCount] Nenhum membro possui o cargo "${role.name}"`);
                
                // Debug: verificar se existem membros no servidor
                console.log(`[SubscriberCount] Total de membros no servidor: ${guild.members.cache.size}`);
                
                // Verificar se há membros com outros cargos (debug)
                const membersWithAnyRole = guild.members.cache.filter(member => member.roles.cache.size > 1); // > 1 porque @everyone sempre existe
                console.log(`[SubscriberCount] Membros com pelo menos um cargo: ${membersWithAnyRole.size}`);
            }

            // Criar novo nome do canal
            const newChannelName = `👥 | ${membersWithRole} Subscribers`;

            // Verificar se o nome já está correto para evitar requisições desnecessárias
            if (channel.name === newChannelName) {
                console.log('[SubscriberCount] Nome do canal já está atualizado');
                return;
            }

            // Verificar se o bot tem permissão para gerenciar o canal
            const botMember = await guild.members.fetch(this.client.user.id);
            if (!channel.permissionsFor(botMember).has('ManageChannels')) {
                console.error('[SubscriberCount] Bot não tem permissão para gerenciar canais');
                return;
            }

            // Atualizar nome do canal
            await channel.setName(newChannelName);
            console.log(`[SubscriberCount] ✅ Canal atualizado: "${newChannelName}"`);

            // Log detalhado
            console.log(`[SubscriberCount] Atualização concluída:
- Canal: ${channel.name}
- Cargo: ${role.name}
- Membros com cargo: ${membersWithRole}
- Próxima atualização: ${new Date(Date.now() + this.updateIntervalMs).toLocaleString('pt-BR')}`);

        } catch (error) {
            console.error('[SubscriberCount] Erro ao atualizar contador:', error);
        }
    }

    /**
     * Força uma atualização manual (para comandos administrativos)
     */
    async forceUpdate() {
        console.log('[SubscriberCount] Atualização manual solicitada');
        await this.updateSubscriberCount();
    }

    /**
     * Para o serviço
     */
    stop() {
        if (this.interval) {
            clearInterval(this.interval);
            this.interval = null;
            console.log('[SubscriberCount] Serviço parado');
        }
    }

    /**
     * Obtém informações do status atual
     */
    getStatus() {
        return {
            isRunning: this.interval !== null,
            channelId: this.channelId,
            roleId: this.roleId,
            updateInterval: '5 horas',
            nextUpdate: this.interval ? new Date(Date.now() + this.updateIntervalMs).toLocaleString('pt-BR') : 'Não agendado'
        };
    }
}

module.exports = new SubscriberCountService();
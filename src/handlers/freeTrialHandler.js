const { EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
const freeTrialService = require('../services/freeTrialService');
const { prisma } = require('../database');

/**
 * Handler para o botão de solicitação de Free Trial
 * @param {Object} interaction - Interação do botão
 */
async function handleFreeTrialRequest(interaction) {
    try {
        // Defer a resposta para ter mais tempo de processamento
        await interaction.deferReply({ ephemeral: true });

        const discordId = interaction.user.id;
        const username = interaction.user.username;

        // Verificar se o usuário pode solicitar Free Trial
        const eligibility = await freeTrialService.canUserRequestTrial(discordId);
        
        if (!eligibility.canRequest) {
            const errorEmbed = new EmbedBuilder()
                .setTitle('<:Cancel:1383102045451456572> Free Trial - Não Disponível')
                .setDescription(eligibility.reason)
                .setColor('#FFFFFF')
                .setTimestamp();

            return await interaction.editReply({ embeds: [errorEmbed] });
        }

        // Mostrar embed de processamento
        const processingEmbed = new EmbedBuilder()
            .setTitle('<a:wLoading:1407829634938175698> Criando seu Free Trial...')
            .setDescription(
                '<:Timer:1383102369193263145> Isso pode levar alguns segundos, aguarde...'
            )
            .setColor('#FFFFFF')
            .setTimestamp();

        await interaction.editReply({ embeds: [processingEmbed] });

        // Criar Free Trial
        const result = await freeTrialService.createFreeTrial(discordId, username);

        if (!result.success) {
            const errorEmbed = new EmbedBuilder()
                .setTitle('<:Cancel:1383102045451456572> Erro ao Criar Free Trial')
                .setDescription(result.error)
                .setColor('#FFFFFF')
                .setTimestamp();

            return await interaction.editReply({ embeds: [errorEmbed] });
        }

        // Calcular tempo restante
        const now = new Date();
        const expiresAt = new Date(result.trial.expiresAt);
        const timeLeft = Math.floor((expiresAt - now) / 1000 / 60); // minutos

        // Embed de sucesso
        const successEmbed = new EmbedBuilder()
            .setTitle('<:Check:1383102071611588680> Free Trial - Criado com Sucesso!')
            .setDescription(
                `<:Disk:1383102097867669617> **Disco:** \`${result.trial.diskName}\`\n` +
                `<:Timer:1383102369193263145> **Tempo restante:** ${timeLeft} minutos\n` +
                '<:Light:1408204699156484276> **Próximos passos:**\n' +
                '1. Use o comando `!menu` em DM para acessar seu painel\n' +
                '2. Crie uma máquina virtual com seu disco\n' +
                '3. Aproveite seus 30 minutos de teste!\n\n' +
                '<:xsAlert:1407828867514896525> **Importante:** Seus recursos serão deletados automaticamente após 30 minutos.'
            )
            .setColor('#FFFFFF')
            .addFields(
                {
                    name: '<:Temp:1383102320094740562> Especificações',
                    value: '• **CPU:** 4 vCPUs\n• **RAM:** 28GB\n• **GPU:** Tesla T4\n• **Disco:** 256GB SSD',
                    inline: true
                }
            )
            .setFooter({ 
                text: `Free Trial ID: ${result.trial.id}`, 
                iconURL: interaction.user.displayAvatarURL() 
            })
            .setTimestamp();

        // Botão para acessar o menu
        const menuButton = new ButtonBuilder()
            .setCustomId('open_menu_dm')
            .setLabel('Menu')
            .setStyle(ButtonStyle.Primary)
            .setEmoji('<:Embed:1384549423127990338>');

        const actionRow = new ActionRowBuilder()
            .addComponents(menuButton);

        await interaction.editReply({ 
            embeds: [successEmbed], 
            components: [actionRow] 
        });

        // Enviar DM com instruções detalhadas
        try {
            const dmEmbed = new EmbedBuilder()
                .setTitle('<:Light:1408204699156484276> Seu Free Trial está Ativo!')
                .setDescription(
                    `Olá ${username}! Seu Free Trial foi criado com sucesso.\n\n` +
                    '**Como usar:**\n' +
                    '1. Digite `!menu` aqui nesta DM\n' +
                    '2. Clique em "Criar VM" no painel\n' +
                    '3. Aguarde a criação da máquina\n' +
                    '4. Use as credenciais fornecidas para conectar\n\n' +
                    `**Seu disco:** \`${result.trial.diskName}\`\n` +
                    `**Expira em:** <t:${Math.floor(expiresAt.getTime() / 1000)}:R>\n\n` +
                    '<:xsAlert:1407828867514896525> **Lembre-se:** Todos os recursos serão deletados automaticamente após 30 minutos!'
                )
                .setColor('#FFFFFF')
                .setTimestamp();

            await interaction.user.send({ embeds: [dmEmbed] });
        } catch (dmError) {
            console.log('Não foi possível enviar DM para o usuário:', dmError.message);
        }

        // Log da criação
        console.log(`Free Trial criado para ${username} (${discordId}): ${result.trial.id}`);

    } catch (error) {
        console.error('Erro no handler de Free Trial:', error);
        
        const errorEmbed = new EmbedBuilder()
            .setTitle('<:Cancel:1383102045451456572> Erro Interno')
            .setDescription('Ocorreu um erro interno ao processar sua solicitação. Tente novamente em alguns minutos.')
            .setColor('#FFFFFF')
            .setTimestamp();

        if (interaction.replied || interaction.deferred) {
            await interaction.editReply({ embeds: [errorEmbed] });
        } else {
            await interaction.reply({ embeds: [errorEmbed], ephemeral: true });
        }
    }
}

/**
 * Handler para o botão de abrir menu em DM
 * @param {Object} interaction - Interação do botão
 */
async function handleOpenMenuDM(interaction) {
    try {
        const instructionEmbed = new EmbedBuilder()
            .setTitle('<:Warning:1383102414025916427> Como Acessar o Menu')
            .setDescription(
                '**Para acessar seu painel de controle:**\n\n' +
                '1. Abra uma conversa privada comigo (DM)\n' +
                '2. Digite o comando: `!menu`\n' +
                '3. Use os botões para gerenciar sua VM\n\n' +
                '<:Light:1408204699156484276> **Dica:** Clique no meu nome e selecione "Enviar Mensagem" para abrir a DM.'
            )
            .setColor(0x0099FF)
            .setTimestamp();

        await interaction.reply({ embeds: [instructionEmbed], ephemeral: true });

    } catch (error) {
        console.error('Erro no handler de menu DM:', error);
        await interaction.reply({ 
            content: '<:Cancel:1383102045451456572> Erro ao processar solicitação.', 
            ephemeral: true 
        });
    }
}

module.exports = {
    handleFreeTrialRequest,
    handleOpenMenuDM
};
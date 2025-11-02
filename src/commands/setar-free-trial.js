const { 
    SlashCommandBuilder,
    MessageFlags,
    ContainerBuilder,
    TextDisplayBuilder,
    SectionBuilder,
    ButtonBuilder,
    ButtonStyle,
    SeparatorBuilder,
    PermissionFlagsBits 
} = require('discord.js');
const { prisma } = require('../database');
const azureService = require('../services/azureService');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('setar-free-trial')
        .setDescription('[EQUIPE] Configura o sistema de Free Trial no canal atual')
        .setDefaultMemberPermissions(PermissionFlagsBits.Administrator),
    
    async execute(interaction) {
        try {
            // Verificar se o comando está sendo usado no canal correto
            const ALLOWED_CHANNEL_ID = '1409215330835894463';
            if (interaction.channelId !== ALLOWED_CHANNEL_ID) {
                return await interaction.reply({
                    content: `❌ Este comando só pode ser usado no canal <#${ALLOWED_CHANNEL_ID}>.`,
                    flags: MessageFlags.Ephemeral
                });
            }

            // Container principal do Free Trial
            const container = new ContainerBuilder()
                .setAccentColor(null)
                .addTextDisplayComponents(
                    new TextDisplayBuilder()
                        .setContent("## <:Gift:1383102157699678308> Free Trial! \n**Experimente nossa plataforma gratuitamente!**")
                )
                .addSeparatorComponents(new SeparatorBuilder().setDivider(true));

            // Adicionar texto de benefícios
            container.addTextDisplayComponents(
                new TextDisplayBuilder().setContent(
                    "### <:Pin:1409223152621322250> O que você ganha:\n• Acesso completo por 30 minutos\n• Máquina virtual com GPU Tesla T4\n• 4 vCPUs e 28GB de RAM\n• Disco de 256GB - SSD"
                )
            );

            // Separador
            container.addSeparatorComponents(new SeparatorBuilder().setDivider(true));

            // Adicionar texto de limitações
            container.addTextDisplayComponents(
                new TextDisplayBuilder().setContent(
                    "### <:xsAlert:1407828867514896525> Limitações:\n• Apenas 1 Free Trial por usuário\n• Máximo de 5 instâncias simultâneas\n• Duração limitada a 30 minutos\n• Recursos são deletados automaticamente após expirar"
                )
            );

            // Separador
            container.addSeparatorComponents(new SeparatorBuilder().setDivider(true));

            // Adicionar texto de instruções
            container.addTextDisplayComponents(
                new TextDisplayBuilder().setContent(
                    "### <:Rocket:1383102289425989804> Como funciona:\n1. Clique no botão verde abaixo\n2. Aguarde a criação da sua instância\n3. Receba as credenciais por DM\n4. Comece a usar imediatamente!"
                )
            );

            // Separador
            container.addSeparatorComponents(new SeparatorBuilder().setDivider(true));

            // Seção principal com botão de solicitação
            container.addSectionComponents(
                new SectionBuilder()
                    .addTextDisplayComponents(
                        new TextDisplayBuilder().setContent("<:Light:1408204699156484276> **Para receber o acesso, clique no botão abaixo para solicitar seu Free Trial!**")
                    )
                    .setButtonAccessory(
                        new ButtonBuilder()
                            .setCustomId('request_free_trial')
                            .setLabel('Solicitar Free Trial')
                            .setEmoji('<:wPlay:1384547975510102118>')
                            .setStyle(ButtonStyle.Success)
                    )
            );

        // Footer
        container.addSeparatorComponents(new SeparatorBuilder().setDivider(true))
            .addTextDisplayComponents(
                new TextDisplayBuilder()
                    .setContent("*Free Trial — NEBULA Cloud Gaming ©*")
            );

            // Enviar mensagem com Components v2
            await interaction.reply({
                components: [container],
                flags: MessageFlags.IsComponentsV2
            });

            // Log da ação para monitoramento
            console.log(`[FREE-TRIAL-SETUP] Comando executado por ${interaction.user.tag} no canal ${interaction.channel.name}`);

        } catch (error) {
            console.error('Erro no comando /setar-free-trial:', error);
            
            // Resposta de erro simples
            const errorMessage = '❌ **Erro Interno**\n\nOcorreu um erro interno ao processar o comando.\n*Erro reportado automaticamente*';

            if (interaction.replied || interaction.deferred) {
                await interaction.editReply({ content: errorMessage, flags: MessageFlags.Ephemeral });
            } else {
                await interaction.reply({ content: errorMessage, flags: MessageFlags.Ephemeral });
            }
        }
    }
};
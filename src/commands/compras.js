const { 
    SlashCommandBuilder,
    MessageFlags,
    ContainerBuilder,
    TextDisplayBuilder,
    SectionBuilder,
    ButtonBuilder,
    ButtonStyle,
    SeparatorBuilder,
    ActionRowBuilder
} = require('discord.js');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('compras')
        .setDescription('Envia o painel de compras automáticas com os planos disponíveis'),
    
    async execute(interaction) {
        // Canal permitido
        const targetChannelId = '1396260299690086510';
        if (interaction.channelId !== targetChannelId) {
            return interaction.reply({
                content: '❌ Este comando só pode ser usado no canal de compras.',
                ephemeral: true
            });
        }

        // Buscar planos mensais T4 do banco de dados
        const { prisma } = require('../database');
        
        // Filtrar apenas planos mensais (30 dias) de T4
        const plansT4 = await prisma.plan.findMany({
            where: { 
                isActive: true,
                days: 30,
                vmType: {
                    contains: 'T4'
                }
            },
            orderBy: { vCpus: 'asc' }
        });
        
        // Converter para formato compatível
        const planos = plansT4.map(plan => ({
            id: plan.planId,
            nome: plan.name,
            preco: plan.price,
            descricao: plan.description,
            vCpus: plan.vCpus
        }));

        // Container principal
        const container = new ContainerBuilder()
            .setAccentColor(0xFFFFFF)
            .addTextDisplayComponents(
                new TextDisplayBuilder()
                    .setContent("## <:xsCart:1384547399006945354> Nossas assinaturas\nSelecione um dos planos abaixo para iniciar sua compra:")
            )
            .addSeparatorComponents(new SeparatorBuilder().setDivider(true));

        // Adicionar seções para cada plano
        planos.forEach(plano => {
            container.addSectionComponents(
                new SectionBuilder()
                    .addTextDisplayComponents(
                        new TextDisplayBuilder().setContent(
                            `### ${plano.nome}\n<:Money:1383102246476189797> **R$ ${plano.preco.toFixed(2)}**\n<:Temp:1383102320094740562> ${plano.descricao}`
                        )
                    )
                    .setButtonAccessory(
                        new ButtonBuilder()
                            .setCustomId(`comprar_${plano.id}`)
                            .setLabel(`Comprar`)
                            .setEmoji('<:xsCart:1384547399006945354>')
                            .setStyle(ButtonStyle.Secondary)
                    )
            );
        });

        // Separador antes do rodapé
        container.addSeparatorComponents(new SeparatorBuilder().setDivider(true));

        // Seção com botões de Termos e FAQ dentro do embed
        container.addSectionComponents(
            new SectionBuilder()
                .addTextDisplayComponents(
                    new TextDisplayBuilder().setContent("<:recrut2:1407825600999063574> Informações adicionais:")
                )
                .setButtonAccessory(
                    new ButtonBuilder()
                        .setCustomId('button_terms')
                        .setLabel('Termos de Compra')
                        .setEmoji('<:Timer:1383102369193263145>')
                        .setStyle(ButtonStyle.Secondary)
                )
        );
        container.addSectionComponents(
            new SectionBuilder()
                .addTextDisplayComponents(
                    new TextDisplayBuilder().setContent("<:unknown:1384543553497075752> Precisa de ajuda?")
                )
                .setButtonAccessory(
                    new ButtonBuilder()
                        .setCustomId('button_faq')
                        .setLabel('Perguntas Frequentes')
                        .setEmoji('<:Warning:1383102414025916427>')
                        .setStyle(ButtonStyle.Secondary)
                )
        );

        // Footer
        container.addSeparatorComponents(new SeparatorBuilder().setDivider(true))
            .addTextDisplayComponents(
                new TextDisplayBuilder()
                    .setContent("*Painel de Compras — NEBULA Cloud Gaming ©*")
            );

        // Verificar se já existe mensagem do bot no canal e editar ou criar nova
        try {
            const messages = await interaction.channel.messages.fetch({ limit: 50 });
            const existing = messages.find(msg => 
                msg.author.id === interaction.client.user.id && 
                msg.components.length > 0 && 
                msg.flags.has(MessageFlags.IsComponentsV2)
            );
            
            if (existing) {
                // Editar mensagem existente
                await existing.edit({
                    components: [container],
                    flags: MessageFlags.IsComponentsV2
                });
                
                return interaction.reply({
                    content: '✅ Painel de compras atualizado com sucesso!',
                    ephemeral: true
                });
            } else {
                // Criar nova mensagem
                await interaction.reply({
                    components: [container],
                    flags: MessageFlags.IsComponentsV2
                });
            }
        } catch (err) {
            console.error('Erro ao enviar/editar painel:', err);
            await interaction.reply({
                content: '❌ Erro ao processar painel de compras.',
                ephemeral: true
            });
        }
    },
};

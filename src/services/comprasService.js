const { EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle, ChannelType, PermissionFlagsBits, AttachmentBuilder } = require('discord.js');
const { prisma } = require('../database');
const { criarCobrancaEfiBank, consultarStatusCobranca } = require('../../EFI.js');
const azureService = require('./azureService');
const { sanitizeDiscordUsername } = require('../utils/nameUtils');

// Mapa para armazenar carrinhos ativos
const carrinhos = new Map();

// Mapa para armazenar timeouts de carrinhos
const carrinhoTimeouts = new Map();

/**
 * Reseta o timeout de inatividade de um carrinho
 * @param {string} userId - ID do usuário
 */
function resetarTimeoutCarrinho(userId) {
    // Limpar timeout existente
    const timeoutId = carrinhoTimeouts.get(userId);
    if (timeoutId) {
        clearTimeout(timeoutId);
    }
    
    // Verificar se o carrinho ainda existe e não tem cobrança iniciada
    const carrinhoInfo = carrinhos.get(userId);
    if (carrinhoInfo && !carrinhoInfo.cobranca) {
        // Criar novo timeout de 10 minutos
        const novoTimeoutId = setTimeout(async () => {
            const carrinhoAtual = carrinhos.get(userId);
            if (carrinhoAtual && !carrinhoAtual.cobranca) {
                console.log(`[CARRINHO] Timeout de 10 minutos atingido para usuário: ${userId}`);
                await fecharCarrinho(userId, 'timeout_inativo');
            }
        }, 10 * 60 * 1000); // 10 minutos
        
        carrinhoTimeouts.set(userId, novoTimeoutId);
        console.log(`[CARRINHO] Timeout de inatividade resetado para usuário: ${userId}`);
    }
}

/**
 * Busca todos os planos ativos do banco de dados
 * @returns {Promise<Object>} Objeto com planos indexados por planId
 */
async function getPlansFromDatabase() {
    try {
        const plans = await prisma.plan.findMany({
            where: { isActive: true },
            orderBy: { planId: 'asc' }
        });
        
        // Converter array para objeto indexado por planId para compatibilidade
        const planosObj = {};
        plans.forEach(plan => {
            planosObj[plan.planId] = {
                id: plan.planId,
                nome: plan.name,
                tipo: plan.vmType,
                preco: plan.price,
                descricao: plan.description,
                vcpus: plan.vCpus,
                dias: plan.days
            };
        });
        
        return planosObj;
    } catch (error) {
        console.error('Erro ao buscar planos do banco de dados:', error);
        return {};
    }
}

/**
 * Manipula a seleção de um plano de VM
 * @param {Object} interaction - Interação do Discord
 */
async function handlePlanSelection(interaction) {
    try {
        // Verificar se a interação ainda é válida
        if (interaction.replied || interaction.deferred) {
            return;
        }
        
        await interaction.deferReply({ ephemeral: true });
        
        const planId = interaction.customId.replace('comprar_', '');
        
        // Buscar planos do banco de dados
        const planos = await getPlansFromDatabase();
        const plano = planos[planId];
        
        if (!plano) {
            return await interaction.editReply({
                content: '<:Cancel:1383102045451456572> Plano não encontrado.',
                ephemeral: true
            });
        }
        
        // Verificar se o usuário já tem um carrinho ativo
        const carrinhoExistente = carrinhos.get(interaction.user.id);
        if (carrinhoExistente) {
            return await interaction.editReply({
                content: '<:Cancel:1383102045451456572> Você já possui um carrinho ativo. Finalize a compra atual antes de criar um novo carrinho.',
                ephemeral: true
            });
        }
        
        // Criar canal privado para o carrinho
        const guild = interaction.guild;
        const categoryId = '1363700471369302248';
        
        const sanitizedUsername = sanitizeDiscordUsername(interaction.user.username);
        
        const channel = await guild.channels.create({
            name: `carrinho-${sanitizedUsername}`,
            type: ChannelType.GuildText,
            parent: categoryId,
            permissionOverwrites: [
                {
                    id: guild.id,
                    deny: [PermissionFlagsBits.ViewChannel],
                },
                {
                    id: interaction.user.id,
                    allow: [
                        PermissionFlagsBits.ViewChannel,
                        PermissionFlagsBits.SendMessages,
                        PermissionFlagsBits.ReadMessageHistory
                    ],
                },
                {
                    id: interaction.client.user.id,
                    allow: [
                        PermissionFlagsBits.ViewChannel,
                        PermissionFlagsBits.SendMessages,
                        PermissionFlagsBits.ReadMessageHistory,
                        PermissionFlagsBits.ManageMessages
                    ],
                }
            ],
        });
        
        // Armazenar informações temporárias do carrinho (sem cobrança ainda)
        const carrinhoTemp = {
            channelId: channel.id,
            userId: interaction.user.id,
            guildId: interaction.guild.id,
            plano: plano,
            createdAt: new Date(),
            cupomAplicado: null,
            valorFinal: plano.preco
        };
        
        carrinhos.set(interaction.user.id, carrinhoTemp);
        
        // Criar embed do menu de confirmação
        const embed = new EmbedBuilder()
            .setTitle('<:xsCart:1384547399006945354> Confirmação de Compra')
            .setDescription(`**Plano Selecionado:** ${plano.nome}\n**Tipo:** ${plano.tipo}\n**Descrição:** ${plano.descricao}\n**Valor Original:** R$ ${plano.preco.toFixed(2)}`)
            .setColor('#FFFFFF')
            .addFields(
                {
                    name: '<:Money:1383102246476189797> Resumo da Compra',
                    value: `**Valor:** R$ ${plano.preco.toFixed(2)}\n**Desconto:** R$ 0,00\n**Total:** R$ ${plano.preco.toFixed(2)}`,
                    inline: false
                },
                {
                    name: '<:Code:1407780923675775196> Cupom de Desconto',
                    value: 'Você pode aplicar um cupom de desconto antes de finalizar a compra.',
                    inline: false
                }
            )
            .setFooter({ text: 'Confirme sua compra ou aplique um cupom de desconto' })
            .setTimestamp();
        
        // Criar botões para o menu de confirmação
        const row = new ActionRowBuilder()
            .addComponents(
                new ButtonBuilder()
                    .setCustomId(`aplicarCupom_${interaction.user.id}`)
                    .setLabel('Aplicar Cupom')
                    .setStyle(ButtonStyle.Primary)
                    .setEmoji('<:Code:1407780923675775196>'),
                new ButtonBuilder()
                    .setCustomId(`finalizarCompra_${interaction.user.id}`)
                    .setLabel('Finalizar Compra')
                    .setStyle(ButtonStyle.Success)
                    .setEmoji('<:Check:1383102071611588680>'),
                new ButtonBuilder()
                    .setCustomId(`fecharCarrinho_${interaction.user.id}`)
                    .setLabel('Cancelar')
                    .setStyle(ButtonStyle.Secondary)
                    .setEmoji('<:Bin:1407784102949814402>')
            );
        
        // Enviar mensagem no carrinho
        const carrinhoMessage = await channel.send({
            content: `<@${interaction.user.id}> Confirme sua compra ou aplique um cupom de desconto:`,
            embeds: [embed],
            components: [row]
        });
        
        // Atualizar informações do carrinho com o messageId
        carrinhoTemp.messageId = carrinhoMessage.id;
        carrinhos.set(interaction.user.id, carrinhoTemp);
        
        // Configurar timeout de 10 minutos para carrinho inativo
        const timeoutId = setTimeout(async () => {
            const carrinhoAtual = carrinhos.get(interaction.user.id);
            if (carrinhoAtual && !carrinhoAtual.cobranca) {
                console.log(`[CARRINHO] Timeout de 10 minutos atingido para usuário: ${interaction.user.id}`);
                await fecharCarrinho(interaction.user.id, 'timeout_inativo');
            }
        }, 10 * 60 * 1000); // 10 minutos
        
        // Armazenar o timeout ID para poder cancelá-lo se necessário
        carrinhoTimeouts.set(interaction.user.id, timeoutId);
        
        await interaction.editReply({
            content: `<:Check:1383102071611588680> Carrinho criado! Acesse ${channel} para finalizar sua compra.`,
            ephemeral: true
        });
        
    } catch (error) {
        console.error('Erro ao criar carrinho:', error);
        
        // Verificar se a interação ainda pode ser respondida
        if (!interaction.replied && !interaction.deferred) {
            try {
                await interaction.reply({
                    content: '<:Cancel:1383102045451456572> Erro ao criar carrinho. Tente novamente mais tarde.',
                    ephemeral: true
                });
            } catch (replyError) {
                console.error('Erro ao responder interação:', replyError);
            }
        } else {
            try {
                await interaction.editReply({
                    content: '<:Cancel:1383102045451456572> Erro ao criar carrinho. Tente novamente mais tarde.',
                    ephemeral: true
                });
            } catch (editError) {
                console.error('Erro ao editar resposta da interação:', editError);
            }
        }
    }
}

/**
 * Inicia a verificação automática de pagamento
 * @param {Object} carrinhoInfo - Informações do carrinho
 */
async function iniciarVerificacaoPagamento(carrinhoInfo) {
    console.log(`[PAGAMENTO] Iniciando verificação para txid: ${carrinhoInfo.cobranca.txid}`);
    
    const interval = setInterval(async () => {
        try {
            // Verificar se o carrinho ainda existe
            if (!carrinhos.has(carrinhoInfo.userId)) {
                console.log(`[PAGAMENTO] Carrinho não existe mais para usuário: ${carrinhoInfo.userId}`);
                clearInterval(interval);
                return;
            }
            
            console.log(`[PAGAMENTO] Verificando status para txid: ${carrinhoInfo.cobranca.txid}`);
            
            // Verificar status do pagamento
            const status = await consultarStatusCobranca(carrinhoInfo.cobranca.txid);
            
            console.log(`[PAGAMENTO] Status retornado: ${status}`);
            
            if (status === 'CONCLUIDA') {
                console.log(`[PAGAMENTO] Pagamento aprovado! Processando...`);
                clearInterval(interval);
                await processarPagamentoAprovado(carrinhoInfo);
            } else if (status === null) {
                console.log(`[PAGAMENTO] Erro ao consultar status - status retornado é null`);
            }
            
        } catch (error) {
            console.error('[PAGAMENTO] Erro na verificação de pagamento:', error);
        }
    }, 15000); // Verificar a cada 15 segundos
    
    // Timeout de 15 minutos
    setTimeout(() => {
        console.log(`[PAGAMENTO] Timeout atingido para txid: ${carrinhoInfo.cobranca.txid}`);
        clearInterval(interval);
    }, 15 * 60 * 1000);
}

/**
 * Processa um pagamento aprovado
 * @param {Object} carrinhoInfo - Informações do carrinho
 */
async function processarPagamentoAprovado(carrinhoInfo) {
    try {
        // Obter o client do Discord através da interação armazenada
        const client = global.discordClient;
        const guild = await client.guilds.fetch(process.env.DISCORD_GUILD_ID || carrinhoInfo.guildId);
        const channel = await guild.channels.fetch(carrinhoInfo.channelId);
        const user = await client.users.fetch(carrinhoInfo.userId);
        
        // Calcular dias de validade baseado no plano
        console.log('[DEBUG] Plano completo:', JSON.stringify(carrinhoInfo.plano, null, 2));
        const diasValidade = carrinhoInfo.plano.dias || 30;
        console.log('[DEBUG] Dias de validade calculados:', diasValidade);
        
        // Obter nome do usuário do Discord
        const userName = sanitizeDiscordUsername(user.username);
        
        // Verificar se o usuário já possui um disco ativo
        const existingUserDisk = await prisma.disk.findFirst({
            where: {
                user: {
                    discordId: carrinhoInfo.userId
                },
                isActive: true,
                validUntil: {
                    gte: new Date()
                }
            }
        });
        
        let newDisk;
        let azureDisk = null;
        const planVCpus = carrinhoInfo.plano.vcpus || 4;
        
        if (existingUserDisk) {
            console.log(`[DISK UPDATE] Usuário já possui disco: ${existingUserDisk.name} com ${existingUserDisk.vCpus} vCPUs`);
            console.log(`[DISK UPDATE] Plano assinado tem ${planVCpus} vCPUs`);
            
            // Comparar vCPUs do disco atual com o plano assinado
            const shouldUpdateVCpus = planVCpus > existingUserDisk.vCpus;
            
            if (shouldUpdateVCpus) {
                console.log(`[DISK UPDATE] Atualizando vCPUs de ${existingUserDisk.vCpus} para ${planVCpus}`);
                
                // Atualizar o disco existente com as novas vCPUs e estender validade
                newDisk = await prisma.disk.update({
                    where: { id: existingUserDisk.id },
                    data: {
                        vCpus: planVCpus,
                        validUntil: new Date(existingUserDisk.validUntil.getTime() + diasValidade * 24 * 60 * 60 * 1000)
                    }
                });
                
                console.log(`[DISK UPDATE] Disco atualizado: ${newDisk.name} agora tem ${newDisk.vCpus} vCPUs`);
            } else {
                console.log(`[DISK UPDATE] Mantendo vCPUs atuais (${existingUserDisk.vCpus}) pois são >= ao plano (${planVCpus})`);
                
                // Apenas estender a validade do disco existente
                newDisk = await prisma.disk.update({
                    where: { id: existingUserDisk.id },
                    data: {
                        validUntil: new Date(existingUserDisk.validUntil.getTime() + diasValidade * 24 * 60 * 60 * 1000)
                    }
                });
            }
            
            // Usar o azureDiskId existente para exibição
            azureDisk = { id: existingUserDisk.azureDiskId };
            
        } else {
            console.log(`[DISK CREATE] Usuário não possui disco ativo, criando novo disco`);
            
            const diskName = `ncg-disk-${userName}`;
            
            // Verificar se já existe um disco ativo com o mesmo nome (de outro usuário)
            const existingDiskName = await prisma.disk.findFirst({
                where: {
                    name: diskName,
                    isActive: true,
                    validUntil: {
                        gte: new Date()
                    }
                }
            });
            
            // Se já existe um disco ativo com o mesmo nome, adicionar timestamp
            const finalDiskName = existingDiskName ? `${diskName}-${Date.now()}` : diskName;
            
            // Criar disco no Azure primeiro
            try {
                azureDisk = await azureService.createDiskFromSnapshot(finalDiskName);
            } catch (azureError) {
                console.error('Erro ao criar disco no Azure:', azureError);
                
                // Notificar erro no canal
                const errorEmbed = new EmbedBuilder()
                    .setTitle('<:Cancel:1383102045451456572> Erro na Criação do Disco')
                    .setDescription(`Houve um erro ao criar o disco no Azure. O pagamento foi processado, mas o disco não pôde ser criado.\n\nEntre em contato com o suporte.`)
                    .setColor('#FFFFFF')
                    .setFooter({ text: `ID da Transação: ${carrinhoInfo.cobranca.txid}` })
                    .setTimestamp();
                
                await channel.send({
                    content: `<@${carrinhoInfo.userId}>`,
                    embeds: [errorEmbed]
                });
                
                return;
            }
            
            // Criar disco no banco de dados com azureDiskId
            newDisk = await prisma.disk.create({
                data: {
                    name: finalDiskName,
                    azureDiskId: azureDisk.id,
                    vCpus: planVCpus,
                    sizeGB: 256, // Tamanho padrão para compras automáticas
                    validUntil: new Date(Date.now() + diasValidade * 24 * 60 * 60 * 1000),
                    user: {
                        connectOrCreate: {
                            where: { discordId: carrinhoInfo.userId },
                            create: { discordId: carrinhoInfo.userId }
                        }
                    }
                }
            });
        }
        
        // Processar cupom se aplicado
        let cupomInfo = '';
        console.log('[CUPOM] Verificando se cupom foi aplicado:', carrinhoInfo.cupomAplicado ? 'SIM' : 'NÃO');
        if (carrinhoInfo.cupomAplicado) {
            console.log('[CUPOM] Processando cupom:', carrinhoInfo.cupomAplicado.cupom);
            try {
                // Atualizar contadores do cupom
                await prisma.cupom.update({
                    where: { id: carrinhoInfo.cupomAplicado.id },
                    data: {
                        vendas: {
                            increment: 1
                        },
                        valorTotal: {
                            increment: carrinhoInfo.valorFinal
                        }
                    }
                });
                
                // Buscar ou criar o dono do cupom
                console.log('[CUPOM] Buscando dono do cupom com ID:', carrinhoInfo.cupomAplicado.usuarioId);
                const donoCupom = await prisma.user.upsert({
                    where: { discordId: carrinhoInfo.cupomAplicado.usuarioId },
                    update: {},
                    create: { discordId: carrinhoInfo.cupomAplicado.usuarioId },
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
                
                console.log('[CUPOM] Dono do cupom encontrado:', donoCupom ? 'SIM' : 'NÃO');
                if (donoCupom) {
                    console.log('[CUPOM] Discos ativos do dono:', donoCupom.disks.length);
                    // Calcular dias estimados baseado no plano (10% dos dias do plano, mínimo 1 dia)
                    const diasEstimados = Math.max(1, Math.ceil(diasValidade * 0.1)); // 10% dos dias do plano, mínimo 1 dia
                    console.log('[CUPOM] Dias estimados para comissão:', diasEstimados, 'do plano:', carrinhoInfo.plano.nome);
                    
                    if (donoCupom.disks.length === 0) {
                        // Criar disco para o dono do cupom
                        try {
                            const donoUser = await client.users.fetch(carrinhoInfo.cupomAplicado.usuarioId);
                            const donoUserName = sanitizeDiscordUsername(donoUser.username);
                            const donoDiskName = `ncg-cupom-${donoUserName}`;
                            
                            // Verificar se já existe um disco com esse nome
                            const existingDonoDisk = await prisma.disk.findFirst({
                                where: {
                                    name: donoDiskName,
                                    isActive: true,
                                    validUntil: {
                                        gte: new Date()
                                    }
                                }
                            });
                            
                            const finalDonoDiskName = existingDonoDisk ? `${donoDiskName}-${Date.now()}` : donoDiskName;
                            
                            // Criar disco no Azure para o dono do cupom
                            const donoAzureDisk = await azureService.createDiskFromSnapshot(finalDonoDiskName);
                            
                            // Criar disco no banco de dados para o dono do cupom
                            const donoDisk = await prisma.disk.create({
                                data: {
                                    name: finalDonoDiskName,
                                    azureDiskId: donoAzureDisk.id,
                                    vCpus: carrinhoInfo.plano.vcpus, // Mesmo vCPUs do plano comprado
                                    sizeGB: 256, // Tamanho padrão
                                    validUntil: new Date(Date.now() + diasEstimados * 24 * 60 * 60 * 1000),
                                    user: {
                                        connect: { id: donoCupom.id }
                                    }
                                }
                            });
                            
                            // Enviar DM para o dono do cupom
                            try {
                                const donoDmEmbed = new EmbedBuilder()
                                    .setTitle('<:Check:1383102071611588680> Comissão de Cupom!')
                                    .setDescription(`Seu cupom **${carrinhoInfo.cupomAplicado.cupom}** foi usado em uma compra!\n\nComo você não tinha um disco ativo, criamos um novo disco para você com ${diasEstimados} dias de validade.`)
                                    .setColor('#FFFFFF')
                                    .addFields(
                                    {
                                        name: '<:Disk:1383102097867669617> Novo Disco Criado',
                                        value: `**Nome:** ${donoDisk.name}\n**Tipo:** ${carrinhoInfo.plano.tipo} (${carrinhoInfo.plano.vcpus} vCPUs)\n**Válido até:** ${donoDisk.validUntil.toLocaleDateString('pt-BR')}`,
                                        inline: false
                                    },
                                        {
                                            name: '<:Money:1383102246476189797> Detalhes da Venda',
                                            value: `**Valor da compra:** R$ ${carrinhoInfo.valorFinal.toFixed(2)}\n**Desconto aplicado:** ${carrinhoInfo.cupomAplicado.desconto}%`,
                                            inline: false
                                        }
                                    )
                                    .setTimestamp();
                                
                                await donoUser.send({ embeds: [donoDmEmbed] });
                            } catch (dmError) {
                                console.error('Erro ao enviar DM para dono do cupom:', dmError);
                            }
                            
                            cupomInfo = `\n\n<:Code:1407780923675775196> **Cupom aplicado:** ${carrinhoInfo.cupomAplicado.cupom}\n<:Check:1383102071611588680> Disco criado para o dono do cupom: ${donoDisk.name} (${carrinhoInfo.plano.tipo} - ${diasEstimados} dias)`;
                            
                        } catch (donoError) {
                            console.error('Erro ao criar disco para dono do cupom:', donoError);
                            cupomInfo = `\n\n<:Code:1407780923675775196> **Cupom aplicado:** ${carrinhoInfo.cupomAplicado.cupom}\n<:Cancel:1383102045451456572> Erro ao criar disco para o dono do cupom`;
                        }
                    } else {
                        // Adicionar dias ao disco existente do dono do cupom
                        const discoExistente = donoCupom.disks[0];
                        const novaDataValidade = new Date(discoExistente.validUntil.getTime() + diasEstimados * 24 * 60 * 60 * 1000);
                        
                        await prisma.disk.update({
                            where: { id: discoExistente.id },
                            data: { validUntil: novaDataValidade }
                        });
                        
                        // Enviar DM para o dono do cupom
                        try {
                            const donoUser = await client.users.fetch(carrinhoInfo.cupomAplicado.usuarioId);
                            const donoDmEmbed = new EmbedBuilder()
                                .setTitle('<:Check:1383102071611588680> Comissão de Cupom!')
                                .setDescription(`Seu cupom **${carrinhoInfo.cupomAplicado.cupom}** foi usado em uma compra!\n\nAdicionamos ${diasEstimados} dias ao seu disco existente.`)
                                .setColor('#FFFFFF')
                                .addFields(
                                    {
                                        name: '<:Disk:1383102097867669617> Disco Atualizado',
                                        value: `**Nome:** ${discoExistente.name}\n**Tipo:** ${carrinhoInfo.plano.tipo} (${carrinhoInfo.plano.vcpus} vCPUs)\n**Nova validade:** ${novaDataValidade.toLocaleDateString('pt-BR')}`,
                                        inline: false
                                    },
                                    {
                                        name: '<:Money:1383102246476189797> Detalhes da Venda',
                                        value: `**Valor da compra:** R$ ${carrinhoInfo.valorFinal.toFixed(2)}\n**Desconto aplicado:** ${carrinhoInfo.cupomAplicado.desconto}%`,
                                        inline: false
                                    }
                                )
                                .setTimestamp();
                            
                            await donoUser.send({ embeds: [donoDmEmbed] });
                        } catch (dmError) {
                            console.error('Erro ao enviar DM para dono do cupom:', dmError);
                        }
                        
                        cupomInfo = `\n\n<:Code:1407780923675775196> **Cupom aplicado:** ${carrinhoInfo.cupomAplicado.cupom}\n<:Check:1383102071611588680> ${diasEstimados} dias (${carrinhoInfo.plano.tipo}) adicionados ao disco do dono do cupom`;
                    }
                }
                
            } catch (cupomError) {
                console.error('Erro ao processar cupom:', cupomError);
                cupomInfo = `\n\n<:Code:1407780923675775196> **Cupom aplicado:** ${carrinhoInfo.cupomAplicado.cupom}\n<:Cancel:1383102045451456572> Erro ao processar comissão do cupom`;
            }
        }
        
        // Atualizar embed do carrinho
        const valorExibido = carrinhoInfo.cupomAplicado ? carrinhoInfo.valorFinal : carrinhoInfo.plano.preco;
        const diskAction = existingUserDisk ? 'atualizado' : 'criado';
        const diskActionEmoji = existingUserDisk ? '🔄' : '🎉';
        
        const embedAprovado = new EmbedBuilder()
            .setTitle('<:Check:1383102071611588680> Pagamento Aprovado!')
            .setDescription(`**Plano:** ${carrinhoInfo.plano.nome}\n**Valor:** R$ ${valorExibido.toFixed(2)}\n\n${diskActionEmoji} Seu disco foi ${diskAction} com sucesso!${cupomInfo}`)
            .setColor('#FFFFFF')
            .addFields(
                {
                    name: '<:Disk:1383102097867669617> Informações do Disco',
                    value: `**Nome:** ${newDisk.name}\n**Tipo de VM:** ${carrinhoInfo.plano.tipo} (${newDisk.vCpus} vCPUs)\n**Válido até:** ${newDisk.validUntil.toLocaleDateString('pt-BR')}`,
                    inline: false
                },
                {
                    name: '<:Azure:1383102011242709002> Azure Disk ID',
                    value: `\`${azureDisk.id}\``,
                    inline: false
                }
            )
            .setFooter({ text: `ID da Transação: ${carrinhoInfo.cobranca.txid}` })
            .setTimestamp();
        
        await channel.send({
            content: `<@${carrinhoInfo.userId}>`,
            embeds: [embedAprovado]
        });
        
        // Atribuir cargo de cliente ao usuário
        try {
            const member = await guild.members.fetch(carrinhoInfo.userId);
            const customerRoleId = process.env.DISCORD_CUSTOMER_ROLE;
            
            if (customerRoleId && !member.roles.cache.has(customerRoleId)) {
                await member.roles.add(customerRoleId);
                console.log(`Cargo de cliente atribuído ao usuário ${user.username} (${carrinhoInfo.userId})`);
            }
        } catch (roleError) {
            console.error('Erro ao atribuir cargo de cliente:', roleError);
            await channel.send('<:Sino:1407782054338494590> Disco criado com sucesso, mas houve um erro ao atribuir o cargo de cliente.');
        }

        // Enviar DM ao usuário
        try {
            const dmEmbed = new EmbedBuilder()
                .setTitle('<:xsCart:1384547399006945354> Compra Realizada com Sucesso!')
                .setDescription(`Seu disco **${newDisk.name}** foi ${diskAction} com sucesso!\n\nPara iniciar sua máquina virtual, use o comando \`!menu\` em qualquer canal do servidor.`)
                .setColor('#FFFFFF')
                .addFields(
                    {
                        name: '<:Disk:1383102097867669617> Detalhes do Disco',
                        value: `**Nome:** ${newDisk.name}\n**Tipo:** ${carrinhoInfo.plano.tipo} (${newDisk.vCpus} vCPUs)\n**Válido até:** ${newDisk.validUntil.toLocaleDateString('pt-BR')}`,
                        inline: false
                    },
                    {
                        name: '<:Azure:1383102011242709002> Azure Disk ID',
                        value: `\`${azureDisk.id}\``,
                        inline: false
                    }
                )
                .setTimestamp();

            await user.send({ embeds: [dmEmbed] });
        } catch (error) {
            console.error('Erro ao enviar DM:', error);
            await channel.send('<:Sino:1407782054338494590> Não foi possível enviar uma mensagem privada. Verifique se suas DMs estão abertas.');
        }
        
        // Enviar notificação para canal de vendas
        try {
            const salesChannelId = '1408176709068390574';
            const salesChannel = await client.channels.fetch(salesChannelId);
            
            if (salesChannel) {
                const salesEmbed = new EmbedBuilder()
                    .setTitle('🎉 Nova Compra Aprovada!')
                    .setDescription(`Uma nova compra foi realizada com sucesso!`)
                    .setColor('#00FF00')
                    .addFields(
                        {
                            name: '👤 Cliente',
                            value: `<@${carrinhoInfo.userId}> (${user.username})`,
                            inline: true
                        },
                        {
                            name: '📦 Plano',
                            value: `${carrinhoInfo.plano.nome} (${carrinhoInfo.plano.tipo})`,
                            inline: true
                        },
                        {
                            name: '💰 Valor',
                            value: `R$ ${(carrinhoInfo.cupomAplicado ? carrinhoInfo.valorFinal : carrinhoInfo.plano.preco).toFixed(2)}`,
                            inline: true
                        },
                        {
                            name: '💾 Disco Criado',
                            value: `${newDisk.name}`,
                            inline: true
                        },
                        {
                            name: '📅 Válido até',
                            value: `${newDisk.validUntil.toLocaleDateString('pt-BR')}`,
                            inline: true
                        },
                        {
                            name: '🔗 ID da Transação',
                            value: `\`${carrinhoInfo.cobranca.txid}\``,
                            inline: true
                        }
                    )
                    .setTimestamp();
                
                if (carrinhoInfo.cupomAplicado) {
                    salesEmbed.addFields({
                        name: '🎫 Cupom Aplicado',
                        value: `${carrinhoInfo.cupomAplicado.cupom} (-${carrinhoInfo.cupomAplicado.desconto}%)`,
                        inline: true
                    });
                }
                
                await salesChannel.send({ embeds: [salesEmbed] });
            }
        } catch (error) {
            console.error('Erro ao enviar notificação para canal de vendas:', error);
        }
        
        // Fechar carrinho após 10 segundos
        setTimeout(async () => {
            await fecharCarrinho(carrinhoInfo.userId, 'completed');
        }, 10 * 1000);
        
    } catch (error) {
        console.error('Erro ao processar pagamento aprovado:', error);
    }
}

/**
 * Fecha um carrinho
 * @param {string} userId - ID do usuário
 * @param {string} reason - Motivo do fechamento ('timeout', 'timeout_inativo', 'completed', 'manual')
 */
async function fecharCarrinho(userId, reason = 'manual') {
    try {
        const carrinhoInfo = carrinhos.get(userId);
        if (!carrinhoInfo) return;
        
        // Limpar timeout se existir
        const timeoutId = carrinhoTimeouts.get(userId);
        if (timeoutId) {
            clearTimeout(timeoutId);
            carrinhoTimeouts.delete(userId);
        }
        
        const client = global.discordClient;
        const guild = await client.guilds.fetch(process.env.DISCORD_GUILD_ID || carrinhoInfo.guildId);
        const channel = await guild.channels.fetch(carrinhoInfo.channelId).catch(() => null);
        
        if (channel) {
            if (reason === 'timeout') {
                const embedExpirado = new EmbedBuilder()
                    .setTitle('<:Timer:1383102369193263145> Carrinho Expirado')
                    .setDescription('O tempo para pagamento expirou. Este carrinho será fechado em breve.')
                    .setColor('#ffffff')
                    .setTimestamp();
                
                await channel.send({ embeds: [embedExpirado] });
                
                // Aguardar 30 segundos antes de deletar
                setTimeout(async () => {
                    await channel.delete().catch(console.error);
                }, 30000);
            } else if (reason === 'timeout_inativo') {
                const embedInativo = new EmbedBuilder()
                    .setTitle('<:Timer:1383102369193263145> Carrinho Fechado por Inatividade')
                    .setDescription('Este carrinho foi fechado automaticamente após 10 minutos de inatividade. Você pode criar um novo carrinho a qualquer momento.')
                    .setColor('#ffffff')
                    .setTimestamp();
                
                await channel.send({ embeds: [embedInativo] });
                
                // Aguardar 30 segundos antes de deletar
                setTimeout(async () => {
                    await channel.delete().catch(console.error);
                }, 30000);
            } else {
                await channel.delete().catch(console.error);
            }
        }
        
        carrinhos.delete(userId);
        
    } catch (error) {
        console.error('Erro ao fechar carrinho:', error);
    }
}

/**
 * Manipula o botão de fechar carrinho
 * @param {Object} interaction - Interação do Discord
 */
async function handleFecharCarrinho(interaction) {
    try {
        await interaction.deferReply({ ephemeral: true });
        
        const userId = interaction.customId.replace('fecharCarrinho_', '');
        
        // Verificar se o usuário tem permissão para fechar este carrinho
        if (userId !== interaction.user.id) {
            return await interaction.editReply({
                content: '<:Cancel:1383102045451456572> Você não tem permissão para fechar este carrinho.',
                ephemeral: true
            });
        }
        
        // Verificar se o carrinho existe
        const carrinhoInfo = carrinhos.get(userId);
        if (!carrinhoInfo) {
            return await interaction.editReply({
                content: '<:Cancel:1383102045451456572> Carrinho não encontrado ou já foi fechado.',
                ephemeral: true
            });
        }
        
        // Fechar o carrinho
        await fecharCarrinho(userId, 'manual');
        
        await interaction.editReply({
            content: '<:Check:1383102071611588680> Carrinho fechado com sucesso.',
            ephemeral: true
        });
        
    } catch (error) {
        console.error('Erro ao fechar carrinho:', error);
        
        if (!interaction.replied && !interaction.deferred) {
            try {
                await interaction.reply({
                    content: '<:Cancel:1383102045451456572> Erro ao fechar carrinho. Tente novamente.',
                    ephemeral: true
                });
            } catch (replyError) {
                console.error('Erro ao responder interação:', replyError);
            }
        } else {
            try {
                await interaction.editReply({
                    content: '<:Cancel:1383102045451456572> Erro ao fechar carrinho. Tente novamente.',
                    ephemeral: true
                });
            } catch (editError) {
                console.error('Erro ao editar resposta da interação:', editError);
            }
        }
    }
}

/**
 * Manipula a aplicação de cupom de desconto
 * @param {Object} interaction - Interação do Discord
 */
async function handleAplicarCupom(interaction) {
    try {
        if (interaction.replied || interaction.deferred) {
            return;
        }
        
        await interaction.deferReply({ ephemeral: true });
        
        const userId = interaction.customId.replace('aplicarCupom_', '');
        
        if (userId !== interaction.user.id) {
            return await interaction.editReply({
                content: '<:Cancel:1383102045451456572> Você não pode usar este carrinho.',
                ephemeral: true
            });
        }
        
        const carrinhoInfo = carrinhos.get(interaction.user.id);
        if (!carrinhoInfo) {
            return await interaction.editReply({
                content: '<:Cancel:1383102045451456572> Carrinho não encontrado.',
                ephemeral: true
            });
        }
        
        // Solicitar código do cupom
        await interaction.editReply({
            content: '<:Code:1407780923675775196> Digite o código do seu cupom de desconto:',
            ephemeral: true
        });
        
        // Criar collector para aguardar a resposta
        const channel = await interaction.client.channels.fetch(carrinhoInfo.channelId);
        const filter = (message) => message.author.id === interaction.user.id;
        
        try {
            const collected = await channel.awaitMessages({
                filter,
                max: 1,
                time: 60000, // 1 minuto
                errors: ['time']
            });
            
            const cupomCodigo = collected.first().content.trim().toUpperCase();
            
            // Buscar cupom no banco de dados
        const cupom = await prisma.cupom.findUnique({
            where: { cupom: cupomCodigo }
        });
            
            if (!cupom) {
                await interaction.followUp({
                    content: '<:Cancel:1383102045451456572> Cupom não encontrado ou inválido.',
                    ephemeral: true
                });
                return;
            }
            
            // Verificar se o usuário está tentando usar seu próprio cupom
            if (cupom.usuarioId === interaction.user.id) {
                await interaction.followUp({
                    content: '<:Cancel:1383102045451456572> Você não pode usar seu próprio cupom.',
                    ephemeral: true
                });
                return;
            }
            
            // Verificar se o cupom já foi aplicado
            if (carrinhoInfo.cupomAplicado) {
                await interaction.followUp({
                    content: '<:Cancel:1383102045451456572> Você já aplicou um cupom neste carrinho.',
                    ephemeral: true
                });
                return;
            }
            
            // Resetar timeout de inatividade pois houve atividade
            resetarTimeoutCarrinho(interaction.user.id);
            
            // Aplicar desconto
            const valorOriginal = carrinhoInfo.plano.preco;
            const desconto = valorOriginal * (cupom.desconto / 100);
            const valorFinal = valorOriginal - desconto;
            
            // Atualizar carrinho
            carrinhoInfo.cupomAplicado = cupom;
            carrinhoInfo.valorFinal = valorFinal;
            carrinhos.set(interaction.user.id, carrinhoInfo);
            
            // Atualizar embed do carrinho
            await atualizarEmbedCarrinho(carrinhoInfo);
            
            await interaction.followUp({
                content: `<:Check:1383102071611588680> Cupom aplicado com sucesso! Desconto de ${cupom.desconto}% (R$ ${desconto.toFixed(2)})`,
                ephemeral: true
            });
            
        } catch (error) {
            if (error.message === 'time') {
                await interaction.followUp({
                    content: '<:Cancel:1383102045451456572> Tempo esgotado. Tente novamente.',
                    ephemeral: true
                });
            } else {
                console.error('Erro ao aplicar cupom:', error);
                await interaction.followUp({
                    content: '<:Cancel:1383102045451456572> Erro ao aplicar cupom. Tente novamente.',
                    ephemeral: true
                });
            }
        }
        
    } catch (error) {
        console.error('Erro ao aplicar cupom:', error);
        if (!interaction.replied && !interaction.deferred) {
            await interaction.reply({
                content: '<:Cancel:1383102045451456572> Erro ao aplicar cupom. Tente novamente.',
                ephemeral: true
            });
        }
    }
}

/**
 * Atualiza o embed do carrinho com as informações atuais
 * @param {Object} carrinhoInfo - Informações do carrinho
 */
async function atualizarEmbedCarrinho(carrinhoInfo) {
    try {
        const client = global.discordClient;
        const channel = await client.channels.fetch(carrinhoInfo.channelId);
        const message = await channel.messages.fetch(carrinhoInfo.messageId);
        
        const valorOriginal = carrinhoInfo.plano.preco;
        const desconto = carrinhoInfo.cupomAplicado ? valorOriginal - carrinhoInfo.valorFinal : 0;
        const cupomTexto = carrinhoInfo.cupomAplicado ? `${carrinhoInfo.cupomAplicado.cupom} (-${carrinhoInfo.cupomAplicado.desconto}%)` : 'Nenhum';
        
        const embed = new EmbedBuilder()
            .setTitle('<:xsCart:1384547399006945354> Confirmação de Compra')
            .setDescription(`**Plano Selecionado:** ${carrinhoInfo.plano.nome}\n**Tipo:** ${carrinhoInfo.plano.tipo}\n**Descrição:** ${carrinhoInfo.plano.descricao}\n**Valor Original:** R$ ${valorOriginal.toFixed(2)}`)
            .setColor('#FFFFFF')
            .addFields(
                {
                    name: '<:Money:1383102246476189797> Resumo da Compra',
                    value: `**Valor:** R$ ${valorOriginal.toFixed(2)}\n**Desconto:** R$ ${desconto.toFixed(2)}\n**Total:** R$ ${carrinhoInfo.valorFinal.toFixed(2)}`,
                    inline: false
                },
                {
                    name: '<:Code:1407780923675775196> Cupom Aplicado',
                    value: cupomTexto,
                    inline: false
                }
            )
            .setFooter({ text: 'Confirme sua compra ou aplique um cupom de desconto' })
            .setTimestamp();
        
        await message.edit({ embeds: [embed] });
        
    } catch (error) {
        console.error('Erro ao atualizar embed do carrinho:', error);
    }
}

/**
 * Manipula a finalização da compra
 * @param {Object} interaction - Interação do Discord
 */
async function handleFinalizarCompra(interaction) {
    try {
        if (interaction.replied || interaction.deferred) {
            return;
        }
        
        await interaction.deferReply({ ephemeral: true });
        
        const userId = interaction.customId.replace('finalizarCompra_', '');
        
        if (userId !== interaction.user.id) {
            return await interaction.editReply({
                content: '<:Cancel:1383102045451456572> Você não pode usar este carrinho.',
                ephemeral: true
            });
        }
        
        const carrinhoInfo = carrinhos.get(interaction.user.id);
        if (!carrinhoInfo) {
            return await interaction.editReply({
                content: '<:Cancel:1383102045451456572> Carrinho não encontrado.',
                ephemeral: true
            });
        }
        
        // Criar cobrança no EfiBank com o valor final
        const cobranca = await criarCobrancaEfiBank(
            carrinhoInfo.valorFinal,
            `Compra de VM - ${carrinhoInfo.plano.nome} (${carrinhoInfo.plano.tipo})`,
            15 // 15 minutos de validade
        );
        
        if (!cobranca) {
            return await interaction.editReply({
                content: '<:Cancel:1383102045451456572> Erro ao gerar cobrança. Tente novamente mais tarde.',
                ephemeral: true
            });
        }
        
        // Cancelar timeout de inatividade pois o pagamento foi iniciado
        const timeoutId = carrinhoTimeouts.get(interaction.user.id);
        if (timeoutId) {
            clearTimeout(timeoutId);
            carrinhoTimeouts.delete(interaction.user.id);
            console.log(`[CARRINHO] Timeout de inatividade cancelado para usuário: ${interaction.user.id} - pagamento iniciado`);
        }
        
        // Atualizar carrinho com informações da cobrança
        carrinhoInfo.cobranca = cobranca;
        carrinhoInfo.expiresAt = new Date(Date.now() + 15 * 60 * 1000);
        carrinhos.set(interaction.user.id, carrinhoInfo);
        
        // Criar embed do PIX
        const embed = new EmbedBuilder()
            .setTitle('<:xsCart:1384547399006945354> Pagamento via PIX')
            .setDescription(`**Plano:** ${carrinhoInfo.plano.nome}\n**Valor Total:** R$ ${carrinhoInfo.valorFinal.toFixed(2)}`)
            .setColor('#FFFFFF')
            .addFields(
                {
                    name: '<:Money:1383102246476189797> Informações de Pagamento',
                    value: `**Método:** PIX\n**Validade:** 15 minutos\n**Status:** Aguardando pagamento`,
                    inline: false
                },
                {
                    name: '<:Code:1407780923675775196> QR Code',
                    value: 'Use o QR Code abaixo para efetuar o pagamento via PIX',
                    inline: false
                }
            )
            .setImage('attachment://qrcode.png')
            .setFooter({ text: `ID da Transação: ${cobranca.txid}` })
            .setTimestamp();
        
        // Criar botões para PIX
        const row = new ActionRowBuilder()
            .addComponents(
                new ButtonBuilder()
                    .setCustomId(`pixCopiaECola_${cobranca.txid}`)
                    .setLabel('Copia e Cola')
                    .setStyle(ButtonStyle.Secondary)
                    .setEmoji('<:copy:1407781358499135518>'),
                new ButtonBuilder()
                    .setCustomId(`fecharCarrinho_${interaction.user.id}`)
                    .setLabel('Fechar Carrinho')
                    .setStyle(ButtonStyle.Secondary)
                    .setEmoji('<:Bin:1407784102949814402>')
            );
        
        // Criar attachment do QR Code
        const qrCodeBuffer = Buffer.from(cobranca.qrCodeBase64.replace('data:image/png;base64,', ''), 'base64');
        const qrCodeAttachment = new AttachmentBuilder(qrCodeBuffer, { name: 'qrcode.png' });
        
        // Atualizar mensagem do carrinho
        const channel = await interaction.client.channels.fetch(carrinhoInfo.channelId);
        const message = await channel.messages.fetch(carrinhoInfo.messageId);
        
        await message.edit({
            content: `<@${interaction.user.id}> Complete o pagamento em até 15 minutos:`,
            embeds: [embed],
            components: [row],
            files: [qrCodeAttachment]
        });
        
        // Iniciar verificação de pagamento
        iniciarVerificacaoPagamento(carrinhoInfo);
        
        // Configurar timeout para fechar o carrinho
        setTimeout(async () => {
            await fecharCarrinho(interaction.user.id, 'timeout');
        }, 15 * 60 * 1000); // 15 minutos
        
        await interaction.editReply({
            content: '<:Check:1383102071611588680> PIX gerado com sucesso! Complete o pagamento para finalizar sua compra.',
            ephemeral: true
        });
        
    } catch (error) {
        console.error('Erro ao finalizar compra:', error);
        if (!interaction.replied && !interaction.deferred) {
            await interaction.reply({
                content: '<:Cancel:1383102045451456572> Erro ao finalizar compra. Tente novamente.',
                ephemeral: true
            });
        }
    }
}

module.exports = {
    handlePlanSelection,
    handleFecharCarrinho,
    handleAplicarCupom,
    handleFinalizarCompra,
    fecharCarrinho,
    carrinhos,
    getPlansFromDatabase
};
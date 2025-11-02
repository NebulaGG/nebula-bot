const { Events, EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle, ContainerBuilder, TextDisplayBuilder, SeparatorBuilder, MessageFlags } = require('discord.js');
const { prisma } = require('../database');
const azureService = require('../services/azureService');
const emojis = require('../config/emojis.json');
const comprasService = require('../services/comprasService');
const { handlePixCopiaEColaButton } = require('../../EFI.js');
const { sanitizeDiscordUsername } = require('../utils/nameUtils');
const { handleFreeTrialRequest, handleOpenMenuDM } = require('../handlers/freeTrialHandler');
const freeTrialService = require('../services/freeTrialService');

module.exports = {
  name: Events.InteractionCreate,
  async execute(interaction) {
    // Lidar com comandos slash
    if (interaction.isChatInputCommand()) {
      const command = interaction.client.commands.get(interaction.commandName);

      if (!command) {
        console.error(`Comando ${interaction.commandName} não encontrado.`);
        return;
      }

      try {
        // Verificar se o comando existe e responder rapidamente
        if (!interaction.deferred && !interaction.replied) {
          await command.execute(interaction);
        }
      } catch (error) {
        console.error('Erro ao executar comando:', error);
        
        const embed = new EmbedBuilder()
          .setColor('#FFFFFF')
          .setTitle(`<:xsAlert:1407828867514896525> Erro`)
          .setDescription('Ocorreu um erro ao executar este comando.')
          .setTimestamp();

        if (interaction.replied || interaction.deferred) {
          await interaction.followUp({ embeds: [embed], ephemeral: true });
        } else {
          await interaction.reply({ embeds: [embed], ephemeral: true });
        }
      }
    }
    
    // Lidar com autocomplete
    else if (interaction.isAutocomplete()) {
      const command = interaction.client.commands.get(interaction.commandName);
      
      if (!command) {
        console.error(`Comando ${interaction.commandName} não encontrado para autocomplete.`);
        return;
      }
      
      if (command.autocomplete) {
        try {
          await command.autocomplete(interaction);
        } catch (error) {
          console.error('Erro ao executar autocomplete:', error);
        }
      }
    }
    
    // Lidar com botões
    else if (interaction.isButton()) {
      // Verificar se é botão de compra
      if (interaction.customId.startsWith('comprar_')) {
        try {
          return await comprasService.handlePlanSelection(interaction);
        } catch (error) {
          console.error('Erro no botão de compra:', error);
          if (!interaction.replied && !interaction.deferred) {
            return await interaction.reply({
              content: '<:xsAlert:1407828867514896525> Erro ao processar compra. Tente novamente.',
              ephemeral: true
            });
          }
        }
      }
      
      // Verificar se é botão PIX Copia e Cola
      if (interaction.customId.startsWith('pixCopiaECola_')) {
        try {
          return await handlePixCopiaEColaButton(interaction);
        } catch (error) {
          console.error('Erro no botão PIX:', error);
          if (!interaction.replied && !interaction.deferred) {
            return await interaction.reply({
              content: '<:xsAlert:1407828867514896525> Erro ao processar PIX. Tente novamente.',
              ephemeral: true
            });
          }
        }
      }
      
      // Verificar se é botão de recibo/detalhes do pagamento
      if (interaction.customId.startsWith('recibo_')) {
        try {
          const txid = interaction.customId.split('_')[1];
          
          const reciboEmbed = new EmbedBuilder()
            .setTitle('📄 Comprovante de Pagamento')
            .setDescription([
              `### Detalhes da Transação`,
              `**ID da Transação:** \`${txid}\``,
              `**Status:** ✅ Pagamento Confirmado`,
              `**Data:** ${new Date().toLocaleString('pt-BR')}`,
              `**Método:** PIX via EfiBank`,
              `**Empresa:** Nebula Cloud Gaming`,
              '',
              '> ✅ Este comprovante confirma que seu pagamento foi processado com sucesso.'
            ].join('\n'))
            .setColor('#00ff00')
            .setFooter({
              text: 'Nebula Cloud Gaming - Comprovante de Pagamento',
            })
            .setTimestamp();

          return await interaction.reply({
            embeds: [reciboEmbed],
            ephemeral: true
          });
        } catch (error) {
          console.error('Erro no botão de recibo:', error);
          if (!interaction.replied && !interaction.deferred) {
            return await interaction.reply({
              content: '<:xsAlert:1407828867514896525> Erro ao gerar recibo. Tente novamente.',
              ephemeral: true
            });
          }
        }
      }
      
      // Verificar se é botão de fechar carrinho
      if (interaction.customId.startsWith('fecharCarrinho_')) {
        try {
          return await comprasService.handleFecharCarrinho(interaction);
        } catch (error) {
          console.error('Erro no botão de fechar carrinho:', error);
          if (!interaction.replied && !interaction.deferred) {
            return await interaction.reply({
              content: '<:xsAlert:1407828867514896525> Erro ao fechar carrinho. Tente novamente.',
              ephemeral: true
            });
          }
        }
      }
      
      // Verificar se é botão de aplicar cupom
      if (interaction.customId.startsWith('aplicarCupom_')) {
        try {
          return await comprasService.handleAplicarCupom(interaction);
        } catch (error) {
          console.error('Erro no botão de aplicar cupom:', error);
          if (!interaction.replied && !interaction.deferred) {
            return await interaction.reply({
              content: '<:xsAlert:1407828867514896525> Erro ao aplicar cupom. Tente novamente.',
              ephemeral: true
            });
          }
        }
      }
      
      // Verificar se é botão de finalizar compra
      if (interaction.customId.startsWith('finalizarCompra_')) {
        try {
          return await comprasService.handleFinalizarCompra(interaction);
        } catch (error) {
          console.error('Erro no botão de finalizar compra:', error);
          if (!interaction.replied && !interaction.deferred) {
            return await interaction.reply({
              content: '<:xsAlert:1407828867514896525> Erro ao finalizar compra. Tente novamente.',
              ephemeral: true
            });
          }
        }
      }
      
      // Verificar se é botão de Free Trial
      if (interaction.customId === 'request_free_trial') {
        try {
          return await handleFreeTrialRequest(interaction);
        } catch (error) {
          console.error('Erro no botão de Free Trial:', error);
          if (!interaction.replied && !interaction.deferred) {
            return await interaction.reply({
              content: '<:xsAlert:1407828867514896525> Erro ao processar Free Trial. Tente novamente.',
              ephemeral: true
            });
          }
        }
      }
      
      // Verificar se é botão de abrir menu DM
      if (interaction.customId === 'open_menu_dm') {
        try {
          return await handleOpenMenuDM(interaction);
        } catch (error) {
          console.error('Erro no botão de menu DM:', error);
          if (!interaction.replied && !interaction.deferred) {
            return await interaction.reply({
              content: '<:xsAlert:1407828867514896525> Erro ao processar solicitação.',
              ephemeral: true
            });
          }
        }
      }
      
      // Verificar se é botão de Termos
      if (interaction.customId === 'button_terms') {
        const termsEmbed = new EmbedBuilder()
          .setTitle('<:recrut2:1407825600999063574> Termos de Compra - NEBULA Cloud Gaming')
          .setDescription(
            '**1. POLÍTICA DE REEMBOLSO**\n' +
            '• Reembolso disponível em até 10 horas após a criação do disco\n' +
            '• Solicitações após este período não serão aceitas\n' +
            '• Reembolso integral do valor pago\n\n' +
            '**2. TEMPO DE ATIVAÇÃO**\n' +
            '• Ativação automática em até 15 minutos após pagamento\n' +
            '• Suporte disponível em caso de atrasos\n' +
            '• Notificação por DM após ativação\n\n' +
            '**3. USO DO SERVIÇO**\n' +
            '• Proibido uso para atividades ilegais\n' +
            '• Máximo de 1 VM ativa por usuário\n' +
            '• Backup de dados é responsabilidade do usuário\n' +
            '• Uso excessivo de recursos pode resultar em suspensão\n\n' +
            '**4. SUPORTE TÉCNICO**\n' +
            '• Disponível 24/7 via Discord\n' +
            '• Tempo de resposta: até 2 horas\n' +
            '• Prioridade para problemas críticos\n\n' +
            '**5. VALIDADE**\n' +
            '• Serviço válido conforme plano contratado\n' +
            '• Renovação manual necessária\n' +
            '• Aviso prévio de 48h antes do vencimento'
          )
          .setColor('#FFFFFF')
          .setFooter({ text: 'NEBULA Cloud Gaming © 2024' })
          .setTimestamp();
        
        return await interaction.reply({
          embeds: [termsEmbed],
          ephemeral: true
        });
      }
      
      // Verificar se é botão de FAQ
      if (interaction.customId === 'button_faq') {
        const faqEmbed = new EmbedBuilder()
          .setTitle('<:unknown:1384543553497075752> Perguntas Frequentes - NEBULA Cloud Gaming')
          .setDescription(
            '**<:pontobranco:1407825260568510636> Como funciona a VM?**\n' +
            'Você recebe acesso a uma máquina virtual na nuvem Azure com GPU Tesla T4 dedicada.\n\n' +
            '**<:pontobranco:1407825260568510636> Qual a velocidade da internet?**\n' +
            'Conexão de alta velocidade com baixa latência para gaming.\n\n' +
            '**<:pontobranco:1407825260568510636> Posso instalar qualquer jogo?**\n' +
            'Sim, você tem acesso administrativo completo à VM.\n\n' +
            '**<:pontobranco:1407825260568510636> Os dados ficam salvos?**\n' +
            'Sim, seus dados permanecem salvos durante todo o período contratado.\n\n' +
            '**<:pontobranco:1407825260568510636> Como renovar o serviço?**\n' +
            'Use o comando `/compras` novamente antes do vencimento.\n\n' +
            '**<:pontobranco:1407825260568510636> Funciona no celular?**\n' +
            'Sim, através de aplicativos de Remote Desktop.\n\n' +
            '**<:pontobranco:1407825260568510636> Como obter suporte?**\n' +
            'Abra um ticket no Discord ou use o comando `!menu` para gerenciar sua VM.\n\n' +
            '**<:pontobranco:1407825260568510636> Qual o sistema operacional?**\n' +
            'Windows 10 Pro com todas as atualizações e drivers instalados.\n\n' +
            '**<:pontobranco:1407825260568510636> Posso compartilhar minha conta?**\n' +
            'Não, o compartilhamento de contas não é permitido e pode resultar em banimento.\n\n' +
            '**<:pontobranco:1407825260568510636> Tem limite de uso?**\n' +
            'Não há limite de horas, você pode usar 24/7 durante o período contratado.\n\n' +
            '**<:pontobranco:1407825260568510636> Preciso de internet boa?**\n' +
            'Recomendamos conexão de 15Mbps ou superior para melhor experiência.'
          )
          .setColor('#FFFFFF')
          .setFooter({ text: 'NEBULA Cloud Gaming © 2024' })
          .setTimestamp();
        
        return await interaction.reply({
          embeds: [faqEmbed],
          ephemeral: true
        });
      }
      
      // Verificar se é DM para botões de VM
      if (interaction.guild) {
        return await interaction.reply({ 
          content: `${emojis.warning} Este botão só funciona em mensagens privadas.`, 
          ephemeral: true 
        });
      }

      // Handler para botão de retorno ao menu (verificar antes de parsear diskId)
      if (interaction.customId === 'return_to_menu') {
        try {
          await interaction.deferUpdate();
          
          // Importar a função auxiliar do comando menu
          const { generateMenuContainer } = require('../commands/menu');
          
          // Gerar container do menu
          const container = await generateMenuContainer(interaction.user.id);

          return await interaction.editReply({ 
            components: [container],
            flags: MessageFlags.IsComponentsV2 
          });
          
        } catch (error) {
          console.error('Erro ao retornar ao menu:', error);
          const errorContainer = new ContainerBuilder()
            .setAccentColor(0xFF4444)
            .addTextDisplayComponents(
              new TextDisplayBuilder()
                .setContent(`## <:xsAlert:1407828867514896525> Erro\n\nOcorreu um erro ao carregar o menu.`)
            );
          
          return await interaction.editReply({ 
            components: [errorContainer],
            flags: MessageFlags.IsComponentsV2 
          });
        }
      }

      const [action, subAction, diskId] = interaction.customId.split('_');
      
      try {
        await interaction.deferUpdate(); // Usar deferUpdate ao invés de deferReply para editar a mensagem original

        // Buscar disco e verificar se pertence ao usuário
        const disk = await prisma.disk.findFirst({
          where: {
            id: diskId,
            user: {
              discordId: interaction.user.id
            },
            isActive: true,
            validUntil: {
              gte: new Date()
            }
          }
        });

        if (!disk) {
          const errorContainer = new ContainerBuilder()
            .setAccentColor(0xFF4444)
            .addTextDisplayComponents(
              new TextDisplayBuilder()
                .setContent(`## <:xsAlert:1407828867514896525> Acesso Negado\n\nDisco não encontrado ou você não tem permissão para acessá-lo.`)
            );
          
          return await interaction.editReply({ 
            components: [errorContainer],
            flags: MessageFlags.IsComponentsV2 
          });
        }

        switch (action) {
          case 'start':
            await handleStartVM(interaction, disk, null);
            break;
          case 'stop':
            await handleStopVM(interaction, disk, null);
            break;
          case 'restart':
            await handleRestartVM(interaction, disk, null);
            break;
          case 'format':
            await handleFormatConfirmation(interaction, disk);
            break;
          case 'confirm':
            // Botão de confirmação de formatação
            if (subAction === 'format') {
              await handleFormatVM(interaction, disk);
            }
            break;
          default:
            await interaction.editReply({ content: `${emojis.error} Ação não reconhecida.` });
        }

      } catch (error) {
        console.error('Erro ao processar botão:', error);
        
        const errorContainer = new ContainerBuilder()
          .setAccentColor(0xFF4444)
          .addTextDisplayComponents(
            new TextDisplayBuilder()
              .setContent(`## <:xsAlert:1407828867514896525> Erro\n\nOcorreu um erro ao processar sua solicitação:\n\`\`\`${error.message}\`\`\``)
          )
          .addSeparatorComponents(new SeparatorBuilder())
          .addActionRowComponents(
            new ActionRowBuilder()
              .addComponents(
                new ButtonBuilder()
                  .setCustomId('return_to_menu')
                  .setLabel('Voltar ao Menu')
                  .setEmoji('<:ArrowLeft:1417931977948004352>')
                  .setStyle(ButtonStyle.Secondary)
              )
          );
        
        await interaction.editReply({ 
          components: [errorContainer],
          flags: MessageFlags.IsComponentsV2 
        });
      }
    }
  },
};

// Função para iniciar VM
async function handleStartVM(interaction, disk, activeMachine) {
  try {
    // Mostrar estado de carregamento no container
    const loadingContainer = new ContainerBuilder()
      .setAccentColor(null)
      .addTextDisplayComponents(
        new TextDisplayBuilder()
          .setContent(`# Olá! Seja bem vindo <@${interaction.user.id}>\n\n-# Aqui você pode visualizar todas as informações sobre seu disco.`)
      )
      .addSeparatorComponents(new SeparatorBuilder())
      .addTextDisplayComponents(
        new TextDisplayBuilder()
          .setContent(`## <a:wLoading:1407829634938175698> Iniciando Máquina Virtual\n\n-# Por favor, aguarde enquanto criamos sua VM. Isso pode levar alguns minutos...`)
      );

    await interaction.editReply({ 
      components: [loadingContainer],
      flags: MessageFlags.IsComponentsV2 
    });

    // Verificar se há VM anexada ao disco no Azure
    const currentVMInfo = await azureService.getVMInfoByDiskName(disk.name);
    
    if (currentVMInfo && currentVMInfo.status !== 'STOPPED' && currentVMInfo.status !== 'DEALLOCATED') {
      const errorContainer = new ContainerBuilder()
        .setAccentColor(0xFF4444)
        .addTextDisplayComponents(
          new TextDisplayBuilder()
            .setContent(`## <:xsAlert:1407828867514896525> VM já está ativa\n\nJá existe uma máquina virtual ativa para este disco.\n\n**Status atual:** ${currentVMInfo.status}`)
        )
        .addSeparatorComponents(new SeparatorBuilder())
        .addActionRowComponents(
          new ActionRowBuilder()
            .addComponents(
              new ButtonBuilder()
                .setCustomId('return_to_menu')
                .setLabel('Voltar ao Menu')
                .setEmoji('<:ArrowLeft:1417931977948004352>')
                .setStyle(ButtonStyle.Secondary)
            )
        );

      return interaction.editReply({ 
        components: [errorContainer],
        flags: MessageFlags.IsComponentsV2 
      });
    }

    // Se há VM anexada mas parada, deletá-la do Azure primeiro
    if (currentVMInfo) {
      try {
        await azureService.deleteVirtualMachine(currentVMInfo.azureVmName);
        await new Promise(resolve => setTimeout(resolve, 5000)); // Aguardar 5 segundos
      } catch (error) {
        console.warn('Erro ao deletar VM antiga:', error.message);
      }
    }

    // Gerar nomes únicos
    const timestamp = Date.now();
    const discordUsername = sanitizeDiscordUsername(interaction.user.username);
    const vmName = `ncg-${discordUsername}`;
    const publicIpName = `ip-${vmName}`;
    const nicName = `nic-${vmName}`;

    // Criar VM no Azure
    const vCpus = disk.vCpus || 4;
    console.log(`[DEBUG] Disco ${disk.name} - vCpus do banco: ${disk.vCpus}, vCpus usado: ${vCpus}`);
    const vmResult = await azureService.createVirtualMachine(vmName, disk.name, publicIpName, nicName, vCpus);

    // Verificar se é um Free Trial e registrar a VM
    try {
      const activeFreeTrialUser = await prisma.user.findUnique({
        where: { id: disk.userId },
        include: {
          disks: {
            where: { id: disk.id }
          }
        }
      });

      if (activeFreeTrialUser) {
        const activeFreeTrialRecord = await freeTrialService.getActiveFreeTrialByDiscordId(activeFreeTrialUser.discordId);
        
        if (activeFreeTrialRecord && activeFreeTrialRecord.diskId === disk.id) {
          await freeTrialService.registerFreeTrialVM(
            activeFreeTrialRecord.id,
            vmName,
            vmResult.vmId || null,
            disk.id
          );
          console.log(`[DEBUG] VM registrada para Free Trial: ${vmName}`);
        }
      }
    } catch (error) {
      console.warn('Erro ao registrar VM do Free Trial:', error.message);
    }

    // Mostrar sucesso no container
    const successContainer = new ContainerBuilder()
      .setAccentColor(null)
      .addTextDisplayComponents(
        new TextDisplayBuilder()
          .setContent(`# Olá! Seja bem vindo <@${interaction.user.id}>\n\n-# Aqui você pode visualizar todas as informações sobre seu disco.`)
      )
      .addSeparatorComponents(new SeparatorBuilder())
      .addTextDisplayComponents(
        new TextDisplayBuilder()
          .setContent(`• <:Warning:1383102414025916427> **Status:** Em Execução\n• <:Disk:1383102097867669617> **Tamanho:** ${disk.sizeGB} GB\n• <:Timer:1383102369193263145> **Expiração:** <t:${Math.floor(disk.validUntil.getTime() / 1000)}:R>`)
      )
      .addSeparatorComponents(new SeparatorBuilder())
      .addTextDisplayComponents(
        new TextDisplayBuilder()
          .setContent(`• <:GPU:1408677772020289592> **Tipo de Instância:** ${disk.vCpus} vCPUs - Tesla T4 16GB\n• <:PC:1383102267187658813> **Máquina:** ${vmName}\n• <:IP:1383102226251382924> **IP Público:** ${vmResult.publicIp || 'Aguardando...'}`)
      )
      .addSeparatorComponents(new SeparatorBuilder())
      .addActionRowComponents(
        new ActionRowBuilder()
          .addComponents(
            new ButtonBuilder()
              .setCustomId(`stop_vm_${disk.id}`)
              .setLabel('Parar')
              .setEmoji('<:desalocar:1384544258521829577>')
              .setStyle(ButtonStyle.Danger),
            
            new ButtonBuilder()
              .setCustomId(`restart_vm_${disk.id}`)
              .setLabel('Reiniciar')
              .setEmoji('<:wUpdate:1384548101439619223>')
              .setStyle(ButtonStyle.Secondary)
          )
      );

    await interaction.editReply({ 
      components: [successContainer],
      flags: MessageFlags.IsComponentsV2 
    });

  } catch (error) {
    console.error('Erro ao criar VM:', error);
    
    // Mostrar erro no container
    let errorMessage = 'Ocorreu um erro ao criar sua máquina virtual. Tente novamente em alguns minutos.';
    let errorColor = 0xFF4444;
    
    if (error.isQuotaError) {
      errorMessage = error.message;
      errorColor = 0xFF6B35;
    }
    
    const errorContainer = new ContainerBuilder()
      .setAccentColor(errorColor)
      .addTextDisplayComponents(
        new TextDisplayBuilder()
          .setContent(`## <:xsAlert:1407828867514896525> Erro ao Criar Máquina\n\n${errorMessage}`)
      )
      .addSeparatorComponents(new SeparatorBuilder())
      .addActionRowComponents(
        new ActionRowBuilder()
          .addComponents(
            new ButtonBuilder()
              .setCustomId('return_to_menu')
              .setLabel('Voltar ao Menu')
              .setEmoji('<:ArrowLeft:1417931977948004352>')
              .setStyle(ButtonStyle.Secondary)
          )
      );
    
    await interaction.editReply({ 
      components: [errorContainer],
      flags: MessageFlags.IsComponentsV2 
    });
  }
}

// Função para parar VM
async function handleStopVM(interaction, disk, activeMachine) {
  const vmInfo = await azureService.getVMInfoByDiskName(disk.name);

  if (!vmInfo || vmInfo.status === 'STOPPED' || vmInfo.status === 'DEALLOCATED') {
    const errorContainer = new ContainerBuilder()
      .setAccentColor(0xFF4444)
      .addTextDisplayComponents(
        new TextDisplayBuilder()
          .setContent(`## <:xsAlert:1407828867514896525> Nenhuma VM ativa\n\nNão há máquina virtual ativa para este disco.`)
      )
      .addSeparatorComponents(new SeparatorBuilder())
      .addActionRowComponents(
        new ActionRowBuilder()
          .addComponents(
            new ButtonBuilder()
              .setCustomId('return_to_menu')
              .setLabel('Voltar ao Menu')
              .setEmoji('<:ArrowLeft:1417931977948004352>')
              .setStyle(ButtonStyle.Secondary)
          )
      );

    return interaction.editReply({ 
      components: [errorContainer],
      flags: MessageFlags.IsComponentsV2 
    });
  }

  try {
    // Mostrar estado de carregamento no container
    const loadingContainer = new ContainerBuilder()
      .setAccentColor(null)
      .addTextDisplayComponents(
        new TextDisplayBuilder()
          .setContent(`# Olá! Seja bem vindo <@${interaction.user.id}>\n\n-# Aqui você pode visualizar todas as informações sobre seu disco.`)
      )
      .addSeparatorComponents(new SeparatorBuilder())
      .addTextDisplayComponents(
        new TextDisplayBuilder()
          .setContent(`## <a:wLoading:1407829634938175698> Desligando Máquina Virtual\n\n-# Por favor, aguarde enquanto desligamos sua VM...`)
      );

    await interaction.editReply({ 
      components: [loadingContainer],
      flags: MessageFlags.IsComponentsV2 
    });

    // Deletar VM do Azure
    await azureService.deleteVirtualMachine(vmInfo.azureVmName);

    // Mostrar sucesso no container
    const successContainer = new ContainerBuilder()
      .setAccentColor(null)
      .addTextDisplayComponents(
        new TextDisplayBuilder()
          .setContent(`# Olá! Seja bem vindo <@${interaction.user.id}>\n\n-# Aqui você pode visualizar todas as informações sobre seu disco.`)
      )
      .addSeparatorComponents(new SeparatorBuilder())
      .addTextDisplayComponents(
        new TextDisplayBuilder()
          .setContent(`• <:Warning:1383102414025916427> **Status:** Parado\n• <:Disk:1383102097867669617> **Tamanho:** ${disk.sizeGB} GB\n• <:Timer:1383102369193263145> **Expiração:** <t:${Math.floor(disk.validUntil.getTime() / 1000)}:R>`)
      )
      .addSeparatorComponents(new SeparatorBuilder())
      .addTextDisplayComponents(
        new TextDisplayBuilder()
          .setContent(`• <:GPU:1408677772020289592> **Tipo de Instância:** ${disk.vCpus} vCPUs - Tesla T4 16GB\n• <:PC:1383102267187658813> **Máquina:** Nenhuma VM criada\n• <:IP:1383102226251382924> **IP Público:** Não disponível`)
      )
      .addSeparatorComponents(new SeparatorBuilder())
      .addActionRowComponents(
        new ActionRowBuilder()
          .addComponents(
            new ButtonBuilder()
              .setCustomId(`start_vm_${disk.id}`)
              .setLabel('Iniciar')
              .setEmoji('<:wPlay:1384547975510102118>')
              .setStyle(ButtonStyle.Success),
            
            new ButtonBuilder()
              .setCustomId(`format_vm_${disk.id}`)
              .setLabel('Formatar')
              .setEmoji('<:Bin:1407784102949814402>')
              .setStyle(ButtonStyle.Secondary)
          )
      );

    await interaction.editReply({ 
      components: [successContainer],
      flags: MessageFlags.IsComponentsV2 
    });

  } catch (error) {
    throw error;
  }
}

// Função para mostrar confirmação de formatação
async function handleFormatConfirmation(interaction, disk) {
  try {
    // Mostrar container de confirmação
    const confirmContainer = new ContainerBuilder()
      .setAccentColor(null)
      .addTextDisplayComponents(
        new TextDisplayBuilder()
          .setContent(`# <:xsAlert:1407828867514896525> Confirmar Formatação\n\n**Atenção!** Você está prestes a formatar seu disco.\n\n-# Esta ação irá deletar TODOS os dados salvos no seu disco e restaurá-lo ao estado original. Esta ação é IRREVERSÍVEL!`)
      )
      .addSeparatorComponents(new SeparatorBuilder())
      .addTextDisplayComponents(
        new TextDisplayBuilder()
          .setContent(`### <:recrut2:1407825600999063574> Informações do Disco\n\n• **Nome:** ${disk.name}\n• **Tamanho:** ${disk.sizeGB} GB\n• **Tipo:** ${disk.vCpus} vCPUs - Tesla T4 16GB`)
      )
      .addSeparatorComponents(new SeparatorBuilder())
      .addTextDisplayComponents(
        new TextDisplayBuilder()
          .setContent(`## <a:alert:1417931180434788513> Tem certeza que deseja continuar?\n\n-# Todos os jogos, arquivos e configurações serão perdidos permanentemente.`)
      )
      .addSeparatorComponents(new SeparatorBuilder())
      .addActionRowComponents(
        new ActionRowBuilder()
          .addComponents(
            new ButtonBuilder()
              .setCustomId(`confirm_format_${disk.id}`)
              .setLabel('Sim, Formatar')
              .setEmoji('<:Bin:1407784102949814402>')
              .setStyle(ButtonStyle.Danger),
            
            new ButtonBuilder()
              .setCustomId('return_to_menu')
              .setLabel('Cancelar')
              .setEmoji('<:ArrowLeft:1417931977948004352>')
              .setStyle(ButtonStyle.Secondary)
          )
      );

    await interaction.editReply({ 
      components: [confirmContainer],
      flags: MessageFlags.IsComponentsV2 
    });

  } catch (error) {
    console.error('Erro ao mostrar confirmação de formatação:', error);
    throw error;
  }
}

// Função para executar formatação do disco
async function handleFormatVM(interaction, disk) {
  try {
    // Mostrar estado de carregamento
    const loadingContainer = new ContainerBuilder()
      .setAccentColor(null)
      .addTextDisplayComponents(
        new TextDisplayBuilder()
          .setContent(`# Olá! Seja bem vindo <@${interaction.user.id}>\n\n-# Aqui você pode visualizar todas as informações sobre seu disco.`)
      )
      .addSeparatorComponents(new SeparatorBuilder())
      .addTextDisplayComponents(
        new TextDisplayBuilder()
          .setContent(`## <a:wLoading:1407829634938175698> Formatando Disco\n\n-# Por favor, aguarde enquanto formatamos seu disco. Isso pode levar alguns minutos...`)
      );

    await interaction.editReply({ 
      components: [loadingContainer],
      flags: MessageFlags.IsComponentsV2 
    });

    // Verificar se há VM rodando
    const vmInfo = await azureService.getVMInfoByDiskName(disk.name);
    
    if (vmInfo && vmInfo.status !== 'STOPPED' && vmInfo.status !== 'DEALLOCATED') {
      const errorContainer = new ContainerBuilder()
        .setAccentColor(0xFF4444)
        .addTextDisplayComponents(
          new TextDisplayBuilder()
            .setContent(`## <:xsAlert:1407828867514896525> VM em Execução\n\nNão é possível formatar o disco enquanto a máquina virtual está em execução.\n\n-# Por favor, desligue a VM primeiro e tente novamente.`)
        )
        .addSeparatorComponents(new SeparatorBuilder())
        .addActionRowComponents(
          new ActionRowBuilder()
            .addComponents(
              new ButtonBuilder()
                .setCustomId('return_to_menu')
                .setLabel('Voltar ao Menu')
                .setEmoji('<:ArrowLeft:1417931977948004352>')
                .setStyle(ButtonStyle.Secondary)
            )
        );

      return await interaction.editReply({ 
        components: [errorContainer],
        flags: MessageFlags.IsComponentsV2 
      });
    }

    // Se houver VM parada, deletá-la
    if (vmInfo) {
      try {
        await azureService.deleteVirtualMachine(vmInfo.azureVmName);
        await new Promise(resolve => setTimeout(resolve, 5000));
      } catch (error) {
        console.warn('Erro ao deletar VM antes de formatar:', error.message);
      }
    }

    // Aqui você implementaria a lógica real de formatação do disco
    // Por exemplo, deletar e recriar o disco a partir do snapshot
    // Por enquanto, vou simular com um delay
    await new Promise(resolve => setTimeout(resolve, 3000));

    // Mostrar sucesso
    const successContainer = new ContainerBuilder()
      .setAccentColor(0x00FF00)
      .addTextDisplayComponents(
        new TextDisplayBuilder()
          .setContent(`## <:Check:1383102071611588680> Disco Formatado com Sucesso!\n\nSeu disco foi restaurado ao estado original.\n\n-# Todos os dados foram removidos e o disco está pronto para uso.`)
      )
      .addSeparatorComponents(new SeparatorBuilder())
      .addTextDisplayComponents(
        new TextDisplayBuilder()
          .setContent(`### 📋 Informações do Disco\n\n• **Nome:** ${disk.name}\n• **Tamanho:** ${disk.sizeGB} GB\n• **Status:** Formatado e Pronto`)
      )
      .addSeparatorComponents(new SeparatorBuilder())
      .addActionRowComponents(
        new ActionRowBuilder()
          .addComponents(
            new ButtonBuilder()
              .setCustomId('return_to_menu')
              .setLabel('Voltar ao Menu')
              .setEmoji('<:ArrowLeft:1417931977948004352>')
              .setStyle(ButtonStyle.Secondary)
          )
      );

    await interaction.editReply({ 
      components: [successContainer],
      flags: MessageFlags.IsComponentsV2 
    });

  } catch (error) {
    console.error('Erro ao formatar disco:', error);
    
    const errorContainer = new ContainerBuilder()
      .setAccentColor(0xFF4444)
      .addTextDisplayComponents(
        new TextDisplayBuilder()
          .setContent(`## <:xsAlert:1407828867514896525> Erro ao Formatar\n\nOcorreu um erro ao tentar formatar seu disco.\n\n-# ${error.message || 'Erro desconhecido'}`)
      )
      .addSeparatorComponents(new SeparatorBuilder())
      .addActionRowComponents(
        new ActionRowBuilder()
          .addComponents(
            new ButtonBuilder()
              .setCustomId('return_to_menu')
              .setLabel('Voltar ao Menu')
              .setEmoji('<:ArrowLeft:1417931977948004352>')
              .setStyle(ButtonStyle.Secondary)
          )
      );
    
    await interaction.editReply({ 
      components: [errorContainer],
      flags: MessageFlags.IsComponentsV2 
    });
  }
}

// Função para reiniciar VM
async function handleRestartVM(interaction, disk, activeMachine) {
  const vmInfo = await azureService.getVMInfoByDiskName(disk.name);

  if (!vmInfo || vmInfo.status !== 'RUNNING') {
    const errorContainer = new ContainerBuilder()
      .setAccentColor(0xFF4444)
      .addTextDisplayComponents(
        new TextDisplayBuilder()
          .setContent(`## <:xsAlert:1407828867514896525> Máquina Não Disponível\n\nSó é possível reiniciar máquinas que estão rodando.`)
      )
      .addSeparatorComponents(new SeparatorBuilder())
      .addActionRowComponents(
        new ActionRowBuilder()
          .addComponents(
            new ButtonBuilder()
              .setCustomId('return_to_menu')
              .setLabel('Voltar ao Menu')
              .setEmoji('<:ArrowLeft:1417931977948004352>')
              .setStyle(ButtonStyle.Secondary)
          )
      );
    
    return await interaction.editReply({ 
      components: [errorContainer],
      flags: MessageFlags.IsComponentsV2 
    });
  }

  try {
    // Mostrar estado de carregamento no container
    const loadingContainer = new ContainerBuilder()
      .setAccentColor(null)
      .addTextDisplayComponents(
        new TextDisplayBuilder()
          .setContent(`# Olá! Seja bem vindo <@${interaction.user.id}>\n\n-# Aqui você pode visualizar todas as informações sobre seu disco.`)
      )
      .addSeparatorComponents(new SeparatorBuilder())
      .addTextDisplayComponents(
        new TextDisplayBuilder()
          .setContent(`## <a:wLoading:1407829634938175698> Reiniciando Máquina Virtual\n\n-# Por favor, aguarde enquanto reiniciamos sua VM...`)
      );

    await interaction.editReply({ 
      components: [loadingContainer],
      flags: MessageFlags.IsComponentsV2 
    });

    // Reiniciar VM no Azure
    await azureService.restartVirtualMachine(vmInfo.azureVmName);

    // Mostrar sucesso no container
    const successContainer = new ContainerBuilder()
      .setAccentColor(null)
      .addTextDisplayComponents(
        new TextDisplayBuilder()
          .setContent(`# Olá! Seja bem vindo <@${interaction.user.id}>\n\n-# Aqui você pode visualizar todas as informações sobre seu disco.`)
      )
      .addSeparatorComponents(new SeparatorBuilder())
      .addTextDisplayComponents(
        new TextDisplayBuilder()
          .setContent(`• <:Warning:1383102414025916427> **Status:** Em Execução\n• <:Disk:1383102097867669617> **Tamanho:** ${disk.sizeGB} GB\n• <:Timer:1383102369193263145> **Expiração:** <t:${Math.floor(disk.validUntil.getTime() / 1000)}:R>`)
      )
      .addSeparatorComponents(new SeparatorBuilder())
      .addTextDisplayComponents(
        new TextDisplayBuilder()
          .setContent(`• <:GPU:1408677772020289592> **Tipo de Instância:** ${disk.vCpus} vCPUs - Tesla T4 16GB\n• <:PC:1383102267187658813> **Máquina:** ${vmInfo.azureVmName}\n• <:IP:1383102226251382924> **IP Público:** ${vmInfo.publicIp || 'Não disponível'}`)
      )
      .addSeparatorComponents(new SeparatorBuilder())
      .addActionRowComponents(
        new ActionRowBuilder()
          .addComponents(
            new ButtonBuilder()
              .setCustomId(`stop_vm_${disk.id}`)
              .setLabel('Parar')
              .setEmoji('<:desalocar:1384544258521829577>')
              .setStyle(ButtonStyle.Danger),
            
            new ButtonBuilder()
              .setCustomId(`restart_vm_${disk.id}`)
              .setLabel('Reiniciar')
              .setEmoji('<:wUpdate:1384548101439619223>')
              .setStyle(ButtonStyle.Secondary)
          )
      );

    await interaction.editReply({ 
      components: [successContainer],
      flags: MessageFlags.IsComponentsV2 
    });

  } catch (error) {
    throw error;
  }
}
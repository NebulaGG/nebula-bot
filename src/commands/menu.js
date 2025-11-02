const { 
  SlashCommandBuilder,
  ActionRowBuilder, 
  ButtonBuilder, 
  ButtonStyle, 
  ContainerBuilder,
  TextDisplayBuilder,
  SeparatorBuilder,
  MessageFlags
} = require('discord.js');
const { getUserActiveDiskForMenu, prisma } = require('../database');
const azureService = require('../services/azureService');
const emojis = require('../config/emojis.json');

// Função auxiliar para gerar o menu (pode ser reutilizada)
async function generateMenuContainer(userId) {
  // Buscar disco ativo do usuário
  const user = await prisma.user.findUnique({
    where: { discordId: userId },
    include: {
      disks: {
        where: {
          isActive: true,
          validUntil: {
            gte: new Date()
          }
        },
        orderBy: {
          createdAt: 'desc'
        },
        take: 1
      }
    }
  });
  
  const activeDisk = user?.disks[0] || null;

  if (!activeDisk) {
    const container = new ContainerBuilder()
      .setAccentColor(0xFF4444)
      .addTextDisplayComponents(
        new TextDisplayBuilder()
          .setContent(`## <:xsAlert:1407828867514896525> Nenhum Disco Encontrado\n\nVocê não possui nenhum disco associado ou seu disco expirou.\n\nEntre em contato com um administrador para obter acesso.`)
      );
    
    return container;
  }

  // Buscar informações da VM diretamente do Azure
  const vmInfo = await azureService.getVMInfoByDiskName(activeDisk.name);
  
  let vmStatus = 'STOPPED';
  let publicIp = 'Não disponível';
  let privateIp = 'Não disponível';
  let vmName = 'Nenhuma VM criada';
  let statusText = 'Parado';

  if (vmInfo) {
    vmStatus = vmInfo.status;
    publicIp = vmInfo.publicIp || 'Não disponível';
    privateIp = vmInfo.privateIp || 'Não disponível';
    vmName = vmInfo.azureVmName;
    
    switch (vmStatus) {
      case 'STARTING':
        statusText = 'Iniciando...';
        break;
      case 'RUNNING':
        statusText = 'Em Execução';
        break;
      case 'STOPPING':
        statusText = 'Parando...';
        break;
      case 'DEALLOCATED':
      case 'STOPPED':
      default:
        statusText = 'Parado';
    }
  }

  // Criar container principal usando Components V2
  const container = new ContainerBuilder()
    .setAccentColor(null)
    .addTextDisplayComponents(
      new TextDisplayBuilder()
        .setContent(`# Olá! Seja bem vindo <@${userId}>\n\n-# Aqui você pode visualizar todas as informações sobre seu disco.`)
    )
    .addSeparatorComponents(new SeparatorBuilder())
    .addTextDisplayComponents(
      new TextDisplayBuilder()
        .setContent(`• <:Warning:1383102414025916427> **Status:** ${statusText}\n• <:Disk:1383102097867669617> **Tamanho:** ${activeDisk.sizeGB} GB\n• <:Timer:1383102369193263145> **Expiração:** <t:${Math.floor(activeDisk.validUntil.getTime() / 1000)}:R>`)
    )
    .addSeparatorComponents(new SeparatorBuilder())
    .addTextDisplayComponents(
      new TextDisplayBuilder()
        .setContent(`• <:GPU:1408677772020289592> **Tipo de Instância:** ${activeDisk.vCpus} vCPUs - Tesla T4 16GB\n• <:PC:1383102267187658813> **Máquina:** ${vmName}\n• <:IP:1383102226251382924> **IP Público:** ${publicIp}`)
    )
    .addSeparatorComponents(new SeparatorBuilder())
    .addTextDisplayComponents(
      new TextDisplayBuilder()
        .setContent(`• <:User:1383102390944927876> **Usuário:** \`${process.env.VM_USERNAME || 'Administrator'}\`\n• <:wVpn:1384547173370171467> **Senha:** \`${process.env.VM_PASSWORD || 'Nebula@2024'}\``)
    )
    .addSeparatorComponents(new SeparatorBuilder());

  // Adicionar botões de acordo com o status da VM
  const actionRow = new ActionRowBuilder();
  
  if (vmStatus === 'RUNNING' || vmStatus === 'STARTING') {
    // VM ligada ou ligando - mostrar botões Parar e Reiniciar
    actionRow.addComponents(
      new ButtonBuilder()
        .setCustomId(`stop_vm_${activeDisk.id}`)
        .setLabel('Parar')
        .setEmoji('<:desalocar:1384544258521829577>')
        .setStyle(ButtonStyle.Danger)
        .setDisabled(vmStatus === 'STARTING'),
      
      new ButtonBuilder()
        .setCustomId(`restart_vm_${activeDisk.id}`)
        .setLabel('Reiniciar')
        .setEmoji('<:wUpdate:1384548101439619223>')
        .setStyle(ButtonStyle.Secondary)
        .setDisabled(vmStatus !== 'RUNNING')
    );
  } else {
    // VM desligada - mostrar botões Iniciar e Formatar
    actionRow.addComponents(
      new ButtonBuilder()
        .setCustomId(`start_vm_${activeDisk.id}`)
        .setLabel('Iniciar')
        .setEmoji('<:wPlay:1384547975510102118>')
        .setStyle(ButtonStyle.Success),
      
      new ButtonBuilder()
        .setCustomId(`format_vm_${activeDisk.id}`)
        .setLabel('Formatar')
        .setEmoji('<:Bin:1407784102949814402>')
        .setStyle(ButtonStyle.Secondary)
    );
  }
  
  container.addActionRowComponents(actionRow);
  return container;
}

module.exports = {
  data: new SlashCommandBuilder()
    .setName('menu')
    .setDescription('[PUBLICO] Mostra o menu principal com informações do disco')
    .setDMPermission(true),
  
  generateMenuContainer, // Exportar a função auxiliar
  
  async execute(interaction) {
    // Verificar se está em DM
    if (interaction.guild) {
      const errorContainer = new ContainerBuilder()
        .setAccentColor(0xFF4444)
        .addTextDisplayComponents(
          new TextDisplayBuilder()
            .setContent(`## <:Cancel:1383102045451456572> Erro\n\nEste comando só funciona em mensagem direta (DM)!`)
        );

      return await interaction.reply({
        components: [errorContainer],
        flags: MessageFlags.IsComponentsV2,
        ephemeral: true
      });
    }

    try {
      // Responder imediatamente com uma mensagem de loading
      const loadingContainer = new ContainerBuilder()
        .setAccentColor(null)
        .addTextDisplayComponents(
          new TextDisplayBuilder()
            .setContent(`## <a:wLoading:1407829634938175698> Carregando Menu\n\nPor favor, aguarde enquanto carregamos suas informações...`)
        );

      await interaction.reply({
        components: [loadingContainer],
        flags: MessageFlags.IsComponentsV2,
        ephemeral: false,
        fetchReply: true
      });

      // Gerar container do menu
      const container = await generateMenuContainer(interaction.user.id);

      // Editar a mensagem com o menu completo
      await interaction.editReply({ 
        components: [container],
        flags: MessageFlags.IsComponentsV2 
      });

    } catch (error) {
      console.error('Erro no comando menu:', error);
      
      const container = new ContainerBuilder()
        .setAccentColor(0xFF4444)
        .addTextDisplayComponents(
          new TextDisplayBuilder()
            .setContent(`## ${emojis.error} Erro\n\nOcorreu um erro ao carregar o menu. Tente novamente.`)
        );
      
      // Tentar editar a resposta
      if (interaction.deferred) {
        await interaction.editReply({ 
          components: [container],
          flags: MessageFlags.IsComponentsV2 
        });
      } else {
        await interaction.reply({ 
          components: [container],
          flags: MessageFlags.IsComponentsV2,
          ephemeral: true
        });
      }
    }
  },
};

function getStatusEmoji(status) {
  switch (status) {
    case 'RUNNING':
      return '<:wPlay:1384547975510102118>';
    case 'STARTING':
      return '<:wUpdate:1384548101439619223>';
    case 'STOPPING':
      return '<:desalocar:1384544258521829577>';
    case 'STOPPED':
      return '<:desalocar:1384544258521829577>';
    case 'DEALLOCATED':
      return '<:desalocar:1384544258521829577>';
    case 'ERROR':
      return '<:error:1384548132129280000>';
    default:
      return emojis.warning;
  }
}

function getStatusColor(status) {
  switch (status) {
    case 'RUNNING':
      return 0xFFFFFF; // White
    case 'STARTING':
      return 0xFFFFFF; // White
    case 'STOPPING':
      return 0xFFFFFF; // White
    case 'STOPPED':
      return 0xFFFFFF; // White
    case 'DEALLOCATED':
      return 0xFFFFFF; // White
    case 'ERROR':
      return 0xFFFFFF; // White
    default:
      return 0xFFFFFF; // White
  }
}
const { SlashCommandBuilder, EmbedBuilder } = require('discord.js');
const { prisma } = require('../database');
const azureService = require('../services/azureService');
const emojis = require('../config/emojis.json');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('view')
    .setDescription('Exibe as informações de validade do disco de um usuário')
    .setDMPermission(true)
    .addStringOption(option =>
      option.setName('id')
        .setDescription('ID do usuário Discord')
        .setRequired(true)
    ),

  async execute(interaction) {
    // Verificar se é DM
    if (interaction.guild) {
      return; // Ignorar se não for DM
    }

    // Verificar permissões de administrador
    const adminRoleId = process.env.ADMIN_ROLE_ID;
    const guildId = process.env.DISCORD_GUILD_ID;
    
    try {
      const guild = await interaction.client.guilds.fetch(guildId);
      const member = await guild.members.fetch(interaction.user.id);
      
      if (!member.roles.cache.has(adminRoleId)) {
        const embed = new EmbedBuilder()
          .setColor('#FFFFFF')
          .setTitle(`<:xsAlert:1407828867514896525> Acesso Negado`)
          .setDescription('Você não tem permissão para usar este comando.')
          .setTimestamp();
        
        return await interaction.reply({ embeds: [embed], ephemeral: true });
      }
    } catch (error) {
      console.error('Erro ao verificar permissões:', error);
      const embed = new EmbedBuilder()
        .setColor('#FFFFFF')
        .setTitle(`<:xsAlert:1407828867514896525> Erro`)
        .setDescription('Erro ao verificar permissões.')
        .setTimestamp();
      
      return await interaction.reply({ embeds: [embed], ephemeral: true });
    }

    const userId = interaction.options.getString('id');

    try {
      await interaction.deferReply();

      // Buscar usuário
      const user = await prisma.user.findUnique({
        where: { discordId: userId },
        include: {
          disks: {
            where: { isActive: true }
          }
        }
      });

      if (!user || user.disks.length === 0) {
        const embed = new EmbedBuilder()
          .setColor('#FFFFFF')
          .setTitle(`<:xsAlert:1407828867514896525> Nenhum Disco Encontrado`)
          .setDescription(`O usuário <@${userId}> não possui discos ativos.`)
          .setTimestamp();
        
        return await interaction.editReply({ embeds: [embed] });
      }

      const activeDisk = user.disks[0];
      const validadeAtual = new Date(activeDisk.validUntil);

      // Buscar informações da VM no Azure
      const vmInfo = await azureService.getVMInfoByDiskName(activeDisk.name);
      
      let vmStatus = 'Desligada';
      let vmStatusEmoji = '<:desalocar:1384544258521829577>';
      let vmName = 'Nenhuma VM criada';
      let publicIp = 'N/A';
      let privateIp = 'N/A';

      if (vmInfo) {
        vmName = vmInfo.azureVmName;
        publicIp = vmInfo.publicIp || 'N/A';
        privateIp = vmInfo.privateIp || 'N/A';
        
        switch (vmInfo.status) {
          case 'STARTING':
            vmStatus = 'Iniciando...';
            vmStatusEmoji = '<:wUpdate:1384548101439619223>';
            break;
          case 'RUNNING':
            vmStatus = 'Em Execução';
            vmStatusEmoji = '<:wPlay:1384547975510102118>';
            break;
          case 'STOPPING':
            vmStatus = 'Parando...';
            vmStatusEmoji = '<:desalocar:1384544258521829577>';
            break;
          case 'DEALLOCATED':
          case 'STOPPED':
          default:
            vmStatus = 'Desligada';
            vmStatusEmoji = '<:desalocar:1384544258521829577>';
        }
      }

      // Calcular dias restantes
      const now = new Date();
      const diffTime = validadeAtual - now;
      const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
      const diasRestantes = diffDays > 0 ? `${diffDays} dias` : 'Expirado';

      const embed = new EmbedBuilder()
        .setColor('#FFFFFF')
        .setTitle(`<:Info:1383102071611588680> Informações do Usuário`)
        .setDescription(`Aqui estão as informações detalhadas do usuário <@${userId}>:`)
        .addFields(
          { name: `<:Disk:1383102097867669617> Nome do Disco`, value: activeDisk.name, inline: true },
          { name: `<:Disk:1383102097867669617> Tamanho`, value: `${activeDisk.sizeGB} GB`, inline: true },
          { name: `<:OtherCard:1417931399813529813> vCPUs`, value: `${activeDisk.vCpus} vCPUs`, inline: true },
          { name: `<:wPlan:1384551044779999262> Validade`, value: `<t:${Math.floor(validadeAtual.getTime() / 1000)}:F>`, inline: false },
          { name: `<:Timer:1383102369193263145> Tempo Restante`, value: diasRestantes, inline: true },
          { name: `${vmStatusEmoji} Status da VM`, value: vmStatus, inline: true },
          { name: `<:Embed:1384549423127990338> Máquina`, value: vmName, inline: false },
          { name: `<:IP:1383102226251382924> IP Público`, value: publicIp, inline: true }
        )
        .setTimestamp()
        .setFooter({ text: `Consultado por ${interaction.user.tag}` });

      await interaction.editReply({ embeds: [embed] });

      console.log(`[ADMIN] ${interaction.user.tag} consultou a validade do disco ${activeDisk.name} do usuário ${userId}`);

    } catch (error) {
      console.error('Erro ao consultar validade do usuário:', error);
      
      const embed = new EmbedBuilder()
        .setColor('#FFFFFF')
        .setTitle(`<:xsAlert:1407828867514896525> Erro`)
        .setDescription('Ocorreu um erro ao consultar as informações do usuário. Tente novamente.')
        .setTimestamp();
      
      await interaction.editReply({ embeds: [embed] });
    }
  },
};
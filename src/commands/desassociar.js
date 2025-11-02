const { SlashCommandBuilder, EmbedBuilder } = require('discord.js');
const { prisma } = require('../database');
const adminLogger = require('../services/adminLogger');
const emojis = require('../config/emojis.json');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('desassociar')
    .setDescription('[EQUIPE] Remove a associação de um disco do usuário')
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
            where: {
              isActive: true
            },

          }
        }
      });

      if (!user || user.disks.length === 0) {
        const embed = new EmbedBuilder()
          .setColor('#FFFFFF')
          .setTitle(`<:xsAlert:1407828867514896525> Nenhum Disco Encontrado`)
          .setDescription(`O usuário <@${userId}> não possui discos associados.`)
          .setTimestamp();
        
        return await interaction.editReply({ embeds: [embed] });
      }

      const activeDisk = user.disks[0];

      // Verificar se há VM ativa anexada ao disco no Azure
      const azureService = require('../services/azureService');
      const vmInfo = await azureService.getVMInfoByDiskName(activeDisk.name);
      
      if (vmInfo && vmInfo.status !== 'STOPPED' && vmInfo.status !== 'DEALLOCATED') {
        const embed = new EmbedBuilder()
          .setColor('#FFFFFF')
          .setTitle(`<:xsAlert:1407828867514896525> Máquina Ativa`)
          .setDescription(`Não é possível deletar o disco **${activeDisk.name}** pois há uma máquina virtual ativa.\n\n**Status:** ${vmInfo.status}\n\nPare a máquina antes de deletar o disco.`)
          .setTimestamp();
        
        return await interaction.editReply({ embeds: [embed] });
      }

      // Deletar o disco da tabela
      await prisma.disk.delete({
        where: { id: activeDisk.id }
      });

      const embed = new EmbedBuilder()
        .setColor('#FFFFFF')
        .setTitle(`<:Check:1383102071611588680> Disco Deletado`)
        .setDescription(`Disco **${activeDisk.name}** foi deletado com sucesso da conta do usuário <@${userId}>`)
        .addFields(
          { name: `<:Disk:1383102097867669617> Nome do Disco`, value: activeDisk.name, inline: true },
          { name: `<:wPlan:1384551044779999262> Validade`, value: `<t:${Math.floor(activeDisk.validUntil.getTime() / 1000)}:F>`, inline: true }
        )
        .setTimestamp();

      await interaction.editReply({ embeds: [embed] });

      // Log do sucesso
      await adminLogger.logDisassociateDisk(
        interaction.user,
        userId,
        activeDisk.name,
        true
      );

    } catch (error) {
      console.error('Erro ao desassociar disco:', error);
      
      const embed = new EmbedBuilder()
        .setColor('#FFFFFF')
        .setTitle(`<:xsAlert:1407828867514896525> Erro`)
        .setDescription('Ocorreu um erro ao deletar o disco. Tente novamente.')
        .setTimestamp();
      
      await interaction.editReply({ embeds: [embed] });

      // Log do erro
      await adminLogger.logDisassociateDisk(
        interaction.user,
        userId,
        'N/A',
        false,
        error.message
      );
    }
  },
};
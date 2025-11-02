const { SlashCommandBuilder, EmbedBuilder } = require('discord.js');
const { prisma } = require('../database');
const emojis = require('../config/emojis.json');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('alterar-dias')
    .setDescription('Altera a data de validade do disco de um usuário')
    .setDMPermission(true)
    .addStringOption(option =>
      option.setName('id')
        .setDescription('ID do usuário Discord')
        .setRequired(true)
    )
    .addStringOption(option =>
      option.setName('dias')
        .setDescription('Nova data de validade (formato: DD-MM-YYYY)')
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
    const novaDataStr = interaction.options.getString('dias'); // ex: "25-12-2025"

    try {
      await interaction.deferReply();

      // Converter string para Date
      const [dia, mes, ano] = novaDataStr.split('-').map(Number);
      const novaValidade = new Date(ano, mes - 1, dia, 23, 59, 59);

      if (isNaN(novaValidade.getTime())) {
        const embed = new EmbedBuilder()
          .setColor('#FFFFFF')
          .setTitle(`<:xsAlert:1407828867514896525> Data Inválida`)
          .setDescription(`O formato da data deve ser **DD-MM-YYYY**. Você enviou: \`${novaDataStr}\``)
          .setTimestamp();
        
        return await interaction.editReply({ embeds: [embed] });
      }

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

      // Atualizar no banco
      await prisma.disk.update({
        where: { id: activeDisk.id },
        data: { validUntil: novaValidade }
      });

      const embed = new EmbedBuilder()
        .setColor('#FFFFFF')
        .setTitle(`<:Check:1383102071611588680> Validade Alterada`)
        .setDescription(`A validade do disco do usuário <@${userId}> foi alterada com sucesso!`)
        .addFields(
          { name: `<:Disk:1383102097867669617> Nome do Disco`, value: activeDisk.name, inline: true },
          { name: `<:wPlan:1384551044779999262> Validade Anterior`, value: `<t:${Math.floor(validadeAtual.getTime() / 1000)}:F>`, inline: false },
          { name: `<:wPlan:1384551044779999262> Nova Validade`, value: `<t:${Math.floor(novaValidade.getTime() / 1000)}:F>`, inline: false }
        )
        .setTimestamp();

      await interaction.editReply({ embeds: [embed] });

      console.log(`[ADMIN] ${interaction.user.tag} alterou a validade do disco ${activeDisk.name} do usuário ${userId} para ${novaDataStr}`);

    } catch (error) {
      console.error('Erro ao alterar dias do usuário:', error);
      
      const embed = new EmbedBuilder()
        .setColor('#FFFFFF')
        .setTitle(`<:xsAlert:1407828867514896525> Erro`)
        .setDescription('Ocorreu um erro ao alterar a validade do usuário. Tente novamente.')
        .setTimestamp();
      
      await interaction.editReply({ embeds: [embed] });
    }
  },
};
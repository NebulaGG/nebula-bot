const { SlashCommandBuilder, EmbedBuilder } = require('discord.js');
const { prisma } = require('../database');
const adminLogger = require('../services/adminLogger');
const emojis = require('../config/emojis.json');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('aumentar-dias')
    .setDescription('[EQUIPE] Aumenta os dias de validade do disco de um usuário')
    .setDMPermission(true)
    .addStringOption(option =>
      option.setName('id')
        .setDescription('ID do usuário Discord')
        .setRequired(true)
    )
    .addIntegerOption(option =>
      option.setName('dias')
        .setDescription('Número de dias para adicionar')
        .setRequired(true)
        .setMinValue(1)
        .setMaxValue(365)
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
    const diasParaAdicionar = interaction.options.getInteger('dias');

    try {
      await interaction.deferReply();

      // Buscar usuário
      const user = await prisma.user.findUnique({
        where: { discordId: userId },
        include: {
          disks: {
            where: {
              isActive: true
            }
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
      
      // Calcular nova data de validade
      const novaValidade = new Date(validadeAtual);
      novaValidade.setDate(novaValidade.getDate() + diasParaAdicionar);

      // Atualizar o disco no banco de dados
      const diskAtualizado = await prisma.disk.update({
        where: { id: activeDisk.id },
        data: {
          validUntil: novaValidade
        }
      });

      const embed = new EmbedBuilder()
        .setColor('#FFFFFF')
        .setTitle(`<:Check:1383102071611588680> Dias Adicionados`)
        .setDescription(`**${diasParaAdicionar} dias** foram adicionados com sucesso ao disco do usuário <@${userId}>`)
        .addFields(
          { name: `<:Disk:1383102097867669617> Nome do Disco`, value: activeDisk.name, inline: true },
          { name: `<:Calendar:1383102118927007808> Dias Adicionados`, value: `${diasParaAdicionar} dias`, inline: true },
          { name: `<:wPlan:1384551044779999262> Validade Anterior`, value: `<t:${Math.floor(validadeAtual.getTime() / 1000)}:F>`, inline: false },
          { name: `<:wPlan:1384551044779999262> Nova Validade`, value: `<t:${Math.floor(novaValidade.getTime() / 1000)}:F>`, inline: false }
        )
        .setTimestamp();

      await interaction.editReply({ embeds: [embed] });

      // Log da ação
      console.log(`[ADMIN] ${interaction.user.tag} adicionou ${diasParaAdicionar} dias ao disco ${activeDisk.name} do usuário ${userId}`);

    } catch (error) {
      console.error('Erro ao aumentar dias do usuário:', error);
      
      const embed = new EmbedBuilder()
        .setColor('#FFFFFF')
        .setTitle(`<:xsAlert:1407828867514896525> Erro`)
        .setDescription('Ocorreu um erro ao aumentar os dias do usuário. Tente novamente.')
        .setTimestamp();
      
      await interaction.editReply({ embeds: [embed] });
    }
  },
};

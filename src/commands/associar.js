const { SlashCommandBuilder, EmbedBuilder } = require('discord.js');
const { prisma } = require('../database');
const adminLogger = require('../services/adminLogger');
const azureService = require('../services/azureService');
const emojis = require('../config/emojis.json');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('associar')
    .setDescription('[EQUIPE] Associa um disco a um usuário')
    .setDMPermission(true)
    .addStringOption(option =>
      option.setName('id')
        .setDescription('ID do usuário Discord')
        .setRequired(true)
    )
    .addStringOption(option =>
      option.setName('nomedodisco')
        .setDescription('Nome do disco a ser associado')
        .setRequired(true)
        .setAutocomplete(true)
    )
    .addIntegerOption(option =>
      option.setName('dias')
        .setDescription('Validade em dias')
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
    const diskName = interaction.options.getString('nomedodisco');
    const days = interaction.options.getInteger('dias');

    try {
      await interaction.deferReply();

      // Verificar se o usuário existe
      let user = await prisma.user.findUnique({
        where: { discordId: userId }
      });

      if (!user) {
        user = await prisma.user.create({
          data: { discordId: userId }
        });
      }

      // Verificar se já existe um disco ativo para o usuário
      const existingDisk = await prisma.disk.findFirst({
        where: {
          userId: user.id,
          isActive: true,
          validUntil: {
            gte: new Date()
          }
        }
      });

      if (existingDisk) {
        const embed = new EmbedBuilder()
          .setColor('#FFFFFF')
          .setTitle(`<:xsAlert:1407828867514896525> Disco Já Associado`)
          .setDescription(`O usuário <@${userId}> já possui um disco ativo: **${existingDisk.name}**\nValidade: <t:${Math.floor(existingDisk.validUntil.getTime() / 1000)}:F>`)
          .setTimestamp();
        
        return await interaction.editReply({ embeds: [embed] });
      }

      // Calcular data de validade
      const validUntil = new Date();
      validUntil.setDate(validUntil.getDate() + days);

      // Obter informações do disco do Azure para pegar o ID
      let azureDiskId = null;
      try {
        const azureDisks = await azureService.listAllDisks();
        const azureDisk = azureDisks.find(disk => disk.name === diskName);
        if (azureDisk) {
          azureDiskId = azureDisk.id;
        }
      } catch (error) {
        console.warn('Erro ao obter ID do disco do Azure:', error);
      }

      // Criar associação do disco
      const disk = await prisma.disk.create({
        data: {
          name: diskName,
          azureDiskId: azureDiskId,
          userId: user.id,
          validUntil: validUntil,
          isActive: true
        }
      });

      const embed = new EmbedBuilder()
        .setColor('#FFFFFF')
        .setTitle(`<:Check:1383102071611588680> Disco Associado`)
        .setDescription(`Disco **${diskName}** foi associado com sucesso ao usuário <@${userId}>`)
        .addFields(
          { name: `<:Disk:1383102097867669617> Nome do Disco`, value: diskName, inline: true },
          { name: `<:wPlan:1384551044779999262> Validade`, value: `<t:${Math.floor(validUntil.getTime() / 1000)}:F>`, inline: true },
          { name: `<:Timer:1383102369193263145> Dias`, value: `${days} dias`, inline: true }
        )
        .setTimestamp();

      // Adicionar Azure Disk ID se disponível
      if (azureDiskId) {
        embed.addFields(
          { name: `☁️ Azure Disk ID`, value: `\`${azureDiskId}\``, inline: false }
        );
      }

      await interaction.editReply({ embeds: [embed] });

      // Log do sucesso
      await adminLogger.logAssociateDisk(
        interaction.user,
        userId,
        diskName,
        true
      );

    } catch (error) {
      console.error('Erro ao associar disco:', error);
      
      const embed = new EmbedBuilder()
        .setColor('#FFFFFF')
        .setTitle(`<:xsAlert:1407828867514896525> Erro`)
        .setDescription('Ocorreu um erro ao associar o disco. Tente novamente.')
        .setTimestamp();
      
      await interaction.editReply({ embeds: [embed] });

      // Log do erro
      await adminLogger.logAssociateDisk(
        interaction.user,
        userId,
        diskName || 'N/A',
        false,
        error.message
      );
    }
  },

  async autocomplete(interaction) {
    const focusedOption = interaction.options.getFocused(true);
    
    if (focusedOption.name === 'nomedodisco') {
      try {
        // Buscar todos os discos do Azure
        const azureDisks = await azureService.listAllDisks();
        
        // Filtrar discos baseado no input do usuário
        const filtered = azureDisks.filter(disk => 
          disk.name.toLowerCase().includes(focusedOption.value.toLowerCase())
        ).slice(0, 25); // Discord limita a 25 opções
        
        // Criar opções com indicadores visuais
        const choices = filtered.map(disk => {
          let displayName;
          if (disk.isAttached) {
            displayName = `🔴 ${disk.name} (Anexado à ${disk.attachedVmName})`;
          } else {
            displayName = `🟢 ${disk.name} (Disponível)`;
          }
          
          return {
            name: displayName.length > 100 ? displayName.substring(0, 97) + '...' : displayName,
            value: disk.name
          };
        });
        
        await interaction.respond(choices);
      } catch (error) {
        console.error('Erro no autocomplete de discos:', error);
        // Em caso de erro, retornar lista vazia
        await interaction.respond([]);
      }
    }
  }
};
const { SlashCommandBuilder, EmbedBuilder } = require('discord.js');
const { prisma } = require('../database');
const azureService = require('../services/azureService');
const adminLogger = require('../services/adminLogger');
const emojis = require('../config/emojis.json');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('criar')
    .setDescription('[EQUIPE] Cria um novo disco para o usuário')
    .setDMPermission(true)
    .addStringOption(option =>
      option.setName('id')
        .setDescription('ID do usuário Discord')
        .setRequired(true)
    )
    .addStringOption(option =>
      option.setName('nome')
        .setDescription('Nome do disco (será usado como ncg-nomedodisco)')
        .setRequired(true)
        .setMinLength(3)
        .setMaxLength(20)
    )
    .addIntegerOption(option =>
      option.setName('dias')
        .setDescription('Validade em dias')
        .setRequired(true)
        .setMinValue(1)
        .setMaxValue(365)
    )
    .addIntegerOption(option =>
      option.setName('vcpus')
        .setDescription('Número de vCPUs (4, 8 ou 16)')
        .setRequired(false)
        .addChoices(
          { name: '4 vCPUs (Padrão) - Standard_NC4as_T4_v3', value: 4 },
          { name: '8 vCPUs - Standard_NC8as_T4_v3', value: 8 },
          { name: '16 vCPUs - Standard_NC16as_T4_v3', value: 16 }
        )
    )
    .addIntegerOption(option =>
      option.setName('tamanho')
        .setDescription('Tamanho do disco em GB (padrão: 256GB)')
        .setRequired(false)
        .addChoices(
          { name: '128 GB', value: 128 },
          { name: '256 GB (Padrão)', value: 256 },
          { name: '512 GB', value: 512 },
          { name: '1024 GB (1 TB)', value: 1024 },
          { name: '2048 GB (2 TB)', value: 2048 }
        )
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
          .setColor('#FF0000')
          .setTitle(`${emojis.error} Acesso Negado`)
          .setDescription('Você não tem permissão para usar este comando.')
          .setTimestamp();
        
        return await interaction.reply({ embeds: [embed], ephemeral: true });
      }
    } catch (error) {
      console.error('Erro ao verificar permissões:', error);
      const embed = new EmbedBuilder()
        .setColor('#FF0000')
        .setTitle(`${emojis.error} Erro`)
        .setDescription('Erro ao verificar permissões.')
        .setTimestamp();
      
      return await interaction.reply({ embeds: [embed], ephemeral: true });
    }

    const userId = interaction.options.getString('id');
    const diskBaseName = interaction.options.getString('nome');
    const days = interaction.options.getInteger('dias');
    const vCpus = interaction.options.getInteger('vcpus') || 4; // Padrão: 4 vCPUs
    const sizeGB = interaction.options.getInteger('tamanho') || 256; // Padrão: 256 GB

    // Validar nome do disco (apenas letras, números e hífens)
    const nameRegex = /^[a-zA-Z0-9-]+$/;
    if (!nameRegex.test(diskBaseName)) {
      const embed = new EmbedBuilder()
        .setColor('#FF0000')
        .setTitle(`${emojis.error} Nome Inválido`)
        .setDescription('O nome do disco deve conter apenas letras, números e hífens.')
        .setTimestamp();
      
      return await interaction.reply({ embeds: [embed], ephemeral: true });
    }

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

      // Gerar nome do disco com prefixo ncg-
      const diskName = `ncg-${diskBaseName.toLowerCase()}`;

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
          .setColor('#FF8C00')
          .setTitle(`${emojis.warning} Disco Já Existe`)
          .setDescription(`O usuário <@${userId}> já possui um disco ativo: **${existingDisk.name}**\nValidade: <t:${Math.floor(existingDisk.validUntil.getTime() / 1000)}:F>`)
          .setTimestamp();
        
        return await interaction.editReply({ embeds: [embed] });
      }

      // Verificar se já existe um disco com o mesmo nome
      const existingDiskByName = await prisma.disk.findFirst({
        where: {
          name: diskName,
          isActive: true
        }
      });

      if (existingDiskByName) {
        const embed = new EmbedBuilder()
          .setColor('#FF8C00')
          .setTitle(`${emojis.warning} Nome de Disco Já Existe`)
          .setDescription(`Já existe um disco ativo com o nome **${diskName}**\nEscolha um nome diferente.`)
          .setTimestamp();
        
        return await interaction.editReply({ embeds: [embed] });
      }

      // Atualizar embed para mostrar progresso
      const progressEmbed = new EmbedBuilder()
        .setColor('#FFD700')
        .setTitle(`${emojis.loading} Criando Disco`)
        .setDescription(`Criando disco **${diskName}** no Azure...\nEste processo pode levar alguns minutos.`)
        .setTimestamp();
      
      await interaction.editReply({ embeds: [progressEmbed] });

      // Criar disco no Azure
      const azureDisk = await azureService.createDiskFromSnapshot(diskName, sizeGB);

      // Calcular data de validade
      const validUntil = new Date();
      validUntil.setDate(validUntil.getDate() + days);

      // Salvar no banco de dados
      const disk = await prisma.disk.create({
        data: {
          name: diskName,
          azureDiskId: azureDisk.id,
          userId: user.id,
          validUntil: validUntil,
          isActive: true,
          vCpus: vCpus,
          sizeGB: sizeGB
        }
      });

      const embed = new EmbedBuilder()
        .setColor('#00FF00')
        .setTitle(`${emojis.success} Disco Criado`)
        .setDescription(`Disco **${diskName}** foi criado com sucesso para o usuário <@${userId}>`)
        .addFields(
          { name: `${emojis.disk} Nome Escolhido`, value: diskBaseName, inline: true },
          { name: `${emojis.disk} Nome Final`, value: diskName, inline: true },
          { name: `${emojis.calendar} Validade`, value: `<t:${Math.floor(validUntil.getTime() / 1000)}:F>`, inline: true },
          { name: `${emojis.clock} Dias`, value: `${days} dias`, inline: true },
          { name: `${emojis.cpu} vCPUs`, value: `${vCpus} vCPUs`, inline: true },
          { name: `💾 Tamanho`, value: `${sizeGB} GB`, inline: true },
          { name: `${emojis.azure} Azure Disk ID`, value: `\`${azureDisk.id}\``, inline: false }
        )
        .setTimestamp();

      await interaction.editReply({ embeds: [embed] });

      // Log do sucesso
      await adminLogger.logCreateDisk(
        interaction.user,
        userId,
        diskName,
        days,
        true
      );

    } catch (error) {
      console.error('Erro ao criar disco:', error);
      
      const embed = new EmbedBuilder()
        .setColor('#FF0000')
        .setTitle(`${emojis.error} Erro`)
        .setDescription(`Ocorreu um erro ao criar o disco:\n\`\`\`${error.message}\`\`\``)
        .setTimestamp();
      
      await interaction.editReply({ embeds: [embed] });

      // Log do erro
      await adminLogger.logCreateDisk(
        interaction.user,
        userId,
        diskBaseName || 'N/A',
        days || 0,
        false,
        error.message
      );
    }
  },
};
const { SlashCommandBuilder, EmbedBuilder } = require('discord.js');
const azureService = require('../services/azureService');
const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient();

module.exports = {
  data: new SlashCommandBuilder()
    .setName('sincronizar')
    .setDescription('[EQUIPE] Limpa recursos órfãos do Azure (VMs, discos, IPs e NICs não registrados)'),

  async execute(interaction) {
    // Verificar se o usuário tem permissão de administrador
    if (!interaction.member.permissions.has('Administrator')) {
      return interaction.reply({
        content: '<:xsAlert:1407828867514896525> Você não tem permissão para usar este comando.',
        ephemeral: true
      });
    }

    await interaction.deferReply();

    try {
      const embed = new EmbedBuilder()
        .setTitle('🧹 Limpeza de Recursos Órfãos Iniciada')
        .setDescription('Verificando e removendo recursos órfãos do Azure...')
        .setColor('#FFA500')
        .setTimestamp();

      await interaction.editReply({ embeds: [embed] });

      // Executar limpeza de recursos órfãos
      const result = await azureService.cleanupOrphanedAzureResources();

      const totalRemoved = result.orphanedVMs.length + result.orphanedDisks.length + 
                          result.orphanedPublicIPs.length + result.orphanedNICs.length;

      // Criar embed com resultado
      const resultEmbed = new EmbedBuilder()
        .setTitle('✅ Limpeza de Recursos Órfãos Concluída')
        .setColor(totalRemoved > 0 ? '#00FF00' : '#0099FF')
        .setTimestamp()
        .addFields(
          { name: '🖥️ VMs Removidas', value: result.orphanedVMs.length.toString(), inline: true },
          { name: '💾 Discos Removidos', value: result.orphanedDisks.length.toString(), inline: true },
          { name: '🌐 IPs Públicos Removidos', value: result.orphanedPublicIPs.length.toString(), inline: true },
          { name: '🔌 NICs Removidos', value: result.orphanedNICs.length.toString(), inline: true },
          { name: '📊 Total de Recursos', value: totalRemoved.toString(), inline: true },
          { name: '⏱️ Status', value: totalRemoved > 0 ? 'Recursos órfãos encontrados e removidos' : 'Nenhum recurso órfão encontrado', inline: false }
        );

      if (result.errors && result.errors.length > 0) {
        resultEmbed.addFields({
          name: '⚠️ Erros',
          value: result.errors.slice(0, 3).map(err => `${err.type}: ${err.error}`).join('\n') + 
                 (result.errors.length > 3 ? '\n...' : ''),
          inline: false
        });
        resultEmbed.setColor('#FF6600');
      }

      await interaction.editReply({ embeds: [resultEmbed] });

    } catch (error) {
      console.error('Erro na limpeza de recursos órfãos:', error);

      const errorEmbed = new EmbedBuilder()
        .setTitle('❌ Erro na Limpeza de Recursos Órfãos')
        .setDescription(`Ocorreu um erro durante a limpeza:\n\`\`\`${error.message}\`\`\``)
        .setColor('#FF0000')
        .setTimestamp();

      await interaction.editReply({ embeds: [errorEmbed] });
    }
  }
};
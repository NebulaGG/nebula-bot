const { SlashCommandBuilder, EmbedBuilder } = require('discord.js');
const azureService = require('../services/azureService');
const adminLogger = require('../services/adminLogger');
const emojis = require('../config/emojis.json');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('cleanup-azure')
    .setDescription('[EQUIPE] Remove recursos órfãos do Azure (VMs, discos, IPs e NICs não registrados no banco)')
    .setDMPermission(true),

  async execute(interaction) {
    // Verificar se é administrador
    if (!interaction.member?.roles.cache.has(process.env.DISCORD_ADMIN_ROLE_ID)) {
      return interaction.reply({
        content: `${emojis.error} Apenas administradores podem usar este comando.`,
        ephemeral: true
      });
    }

    await interaction.deferReply({ ephemeral: true });

    try {
      // Log da ação
      await adminLogger.logAction(
        interaction.user.id,
        'CLEANUP_AZURE_RESOURCES',
        'Execução manual de limpeza de recursos órfãos do Azure'
      );

      const startTime = Date.now();
      
      // Executar limpeza de recursos órfãos
      const results = await azureService.cleanupOrphanedAzureResources();
      
      const endTime = Date.now();
      const duration = Math.round((endTime - startTime) / 1000);
      
      const totalCleaned = results.orphanedVMs.length + results.orphanedDisks.length + 
                          results.orphanedPublicIPs.length + results.orphanedNICs.length;

      // Criar embed com resultados
      const embed = new EmbedBuilder()
        .setTitle(`${emojis.success} Limpeza de Recursos Azure Concluída`)
        .setColor('#00ff00')
        .setTimestamp()
        .addFields(
          {
            name: '🗑️ Recursos Removidos',
            value: `**Total:** ${totalCleaned} recursos órfãos`,
            inline: false
          },
          {
            name: '💻 Máquinas Virtuais',
            value: `${results.orphanedVMs.length} VMs removidas`,
            inline: true
          },
          {
            name: '💾 Discos',
            value: `${results.orphanedDisks.length} discos removidos`,
            inline: true
          },
          {
            name: '🌐 IPs Públicos',
            value: `${results.orphanedPublicIPs.length} IPs removidos`,
            inline: true
          },
          {
            name: '🔌 Interfaces de Rede',
            value: `${results.orphanedNICs.length} NICs removidos`,
            inline: true
          },
          {
            name: '⏱️ Duração',
            value: `${duration}s`,
            inline: true
          },
          {
            name: '❌ Erros',
            value: `${results.errors.length} erros`,
            inline: true
          }
        );

      // Adicionar detalhes dos recursos removidos se houver
      if (results.orphanedVMs.length > 0) {
        const vmList = results.orphanedVMs.slice(0, 5).map(vm => `• ${vm.name}`).join('\n');
        const moreVMs = results.orphanedVMs.length > 5 ? `\n... e mais ${results.orphanedVMs.length - 5}` : '';
        embed.addFields({
          name: '🗑️ VMs Removidas',
          value: vmList + moreVMs,
          inline: false
        });
      }

      if (results.orphanedDisks.length > 0) {
        const diskList = results.orphanedDisks.slice(0, 5).map(disk => `• ${disk.name} (${disk.sizeGB}GB)`).join('\n');
        const moreDisks = results.orphanedDisks.length > 5 ? `\n... e mais ${results.orphanedDisks.length - 5}` : '';
        embed.addFields({
          name: '💾 Discos Removidos',
          value: diskList + moreDisks,
          inline: false
        });
      }

      // Adicionar erros se houver
      if (results.errors.length > 0) {
        const errorList = results.errors.slice(0, 3).map(error => `• ${error.type}: ${error.error}`).join('\n');
        const moreErrors = results.errors.length > 3 ? `\n... e mais ${results.errors.length - 3}` : '';
        embed.addFields({
          name: '⚠️ Erros Encontrados',
          value: errorList + moreErrors,
          inline: false
        });
        embed.setColor('#ffa500'); // Laranja se houver erros
      }

      // Se nenhum recurso foi encontrado
      if (totalCleaned === 0 && results.errors.length === 0) {
        embed.setDescription('✅ Nenhum recurso órfão encontrado. Todos os recursos estão sincronizados.');
      }

      await interaction.editReply({ embeds: [embed] });

      // Log de sucesso
      await adminLogger.logAction(
        interaction.user.id,
        'CLEANUP_AZURE_RESOURCES_SUCCESS',
        `Limpeza concluída: ${totalCleaned} recursos removidos em ${duration}s`
      );

    } catch (error) {
      console.error('Erro ao executar limpeza de recursos Azure:', error);
      
      // Log do erro
      await adminLogger.logAction(
        interaction.user.id,
        'CLEANUP_AZURE_RESOURCES_ERROR',
        `Erro na limpeza: ${error.message}`
      );

      const errorEmbed = new EmbedBuilder()
        .setTitle(`${emojis.error} Erro na Limpeza de Recursos`)
        .setDescription(`Ocorreu um erro durante a limpeza de recursos órfãos do Azure:\n\`\`\`${error.message}\`\`\``)
        .setColor('#ff0000')
        .setTimestamp();

      await interaction.editReply({ embeds: [errorEmbed] });
    }
  }
};
const { 
  SlashCommandBuilder, 
  ContainerBuilder,
  TextDisplayBuilder,
  SeparatorBuilder,
  MessageFlags
} = require('discord.js');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('clean-dm')
    .setDescription('[PUBLICO] Limpa todas as mensagens do bot na DM')
    .setDMPermission(true), // Permite usar em DM

  async execute(interaction) {
    try {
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

      await interaction.deferReply({ ephemeral: true });

      const channel = interaction.channel;
      let deletedCount = 0;
      let errorCount = 0;

      // Buscar mensagens do bot
      try {
        let messages;
        let lastMessageId;
        
        do {
          const options = { limit: 100 };
          if (lastMessageId) {
            options.before = lastMessageId;
          }
          
          messages = await channel.messages.fetch(options);
          
          if (messages.size === 0) break;
          
          // Filtrar apenas mensagens do bot
          const botMessages = messages.filter(msg => msg.author.id === interaction.client.user.id);
          
          // Deletar cada mensagem do bot
          for (const [messageId, message] of botMessages) {
            try {
              await message.delete();
              deletedCount++;
              
              // Pequeno delay para evitar rate limit
              await new Promise(resolve => setTimeout(resolve, 100));
            } catch (error) {
              errorCount++;
              console.warn(`Erro ao deletar mensagem ${messageId}:`, error.message);
            }
          }
          
          // Pegar o ID da última mensagem para próxima busca
          lastMessageId = messages.last()?.id;
          
          // Pequeno delay entre buscas
          await new Promise(resolve => setTimeout(resolve, 500));
          
        } while (messages.size === 100);

        // Criar resposta de sucesso
        let resultTitle = '## <:Check:1383102071611588680> Limpeza Concluída!';
        let resultDescription = `Foram removidas **${deletedCount}** mensagens do bot desta DM.`;
        
        if (errorCount > 0) {
          resultTitle = '## <:Warning:1383102414025916427> Limpeza Parcial';
          resultDescription = `Foram removidas **${deletedCount}** mensagens do bot.\n**${errorCount}** mensagens não puderam ser removidas (muito antigas ou outros erros).`;
        }
        
        if (deletedCount === 0) {
          resultTitle = '## <:wInfo:1407827982127595641> Nenhuma Mensagem Encontrada';
          resultDescription = 'Não foram encontradas mensagens do bot para remover nesta DM.';
        }

        const successContainer = new ContainerBuilder()
          .setAccentColor(deletedCount > 0 ? 0x00FF00 : 0xFFAA00)
          .addTextDisplayComponents(
            new TextDisplayBuilder()
              .setContent(`${resultTitle}\n\n${resultDescription}`)
          );

        if (deletedCount > 0) {
          successContainer
            .addSeparatorComponents(new SeparatorBuilder())
            .addTextDisplayComponents(
              new TextDisplayBuilder()
                .setContent(`### <:global_StorM:1430285629736091669> Estatísticas\n\n• <:Check:1383102071611588680> **Removidas:** ${deletedCount} mensagens\n• <:Cancel:1383102045451456572> **Erros:** ${errorCount} mensagens\n• <:Timer:1383102369193263145> **Tempo:** Alguns segundos`)
            );
        }

        await interaction.editReply({
          components: [successContainer],
          flags: MessageFlags.IsComponentsV2
        });

      } catch (error) {
        console.error('Erro ao buscar mensagens para limpeza:', error);
        
        const errorContainer = new ContainerBuilder()
          .setAccentColor(0xFF4444)
          .addTextDisplayComponents(
            new TextDisplayBuilder()
              .setContent(`## <:Cancel:1383102045451456572> Erro na Limpeza\n\nOcorreu um erro ao tentar limpar as mensagens. Isso pode acontecer se algumas mensagens forem muito antigas para serem removidas.`)
          )
          .addSeparatorComponents(new SeparatorBuilder())
          .addTextDisplayComponents(
            new TextDisplayBuilder()
              .setContent(`### 🔍 Detalhes Técnicos\n\n• **Mensagens removidas:** ${deletedCount}\n• **Tipo de erro:** ${error.message || 'Erro desconhecido'}`)
          );

        await interaction.editReply({
          components: [errorContainer],
          flags: MessageFlags.IsComponentsV2
        });
      }

    } catch (error) {
      console.error('Erro no comando /clean-dm:', error);
      
      const errorContainer = new ContainerBuilder()
        .setAccentColor(0xFF4444)
        .addTextDisplayComponents(
          new TextDisplayBuilder()
            .setContent(`## <:Cancel:1383102045451456572> Erro Interno\n\nFalha ao processar o comando de limpeza. Tente novamente mais tarde.`)
        );
      
      if (interaction.deferred) {
        await interaction.editReply({ 
          components: [errorContainer],
          flags: MessageFlags.IsComponentsV2
        });
      } else {
        await interaction.reply({ 
          components: [errorContainer],
          flags: MessageFlags.IsComponentsV2,
          ephemeral: true 
        });
      }
    }
  }
};
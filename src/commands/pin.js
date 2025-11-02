const { 
  SlashCommandBuilder, 
  ContainerBuilder,
  TextDisplayBuilder,
  SeparatorBuilder,
  MessageFlags
} = require('discord.js');
const { prisma } = require('../database');
const azureService = require('../services/azureService');
const axios = require('axios');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('pin')
    .setDescription('[PUBLICO] Enviar PIN para sua máquina virtual')
    .addStringOption(option =>
      option.setName('pin')
        .setDescription('O PIN que você deseja enviar')
        .setRequired(true)
    ),

  async execute(interaction) {
    try {
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });

      const pin = interaction.options.getString('pin');
      const userId = interaction.user.id;
      const userName = interaction.user.username;

      // Validar se o PIN foi fornecido
      if (!pin || pin.trim() === '') {
        const errorContainer = new ContainerBuilder()
          .setAccentColor(0xFF4444)
          .addTextDisplayComponents(
            new TextDisplayBuilder()
              .setContent(`## <:Cancel:1383102045451456572> Erro\n\nVocê deve fornecer um PIN válido.`)
          );

        return await interaction.editReply({
          components: [errorContainer],
          flags: MessageFlags.IsComponentsV2
        });
      }

      // Buscar o disco do usuário
      const userDisk = await prisma.disk.findFirst({
        where: {
          user: {
            discordId: userId
          },
          isActive: true
        },

      });

      if (!userDisk) {
        const errorContainer = new ContainerBuilder()
          .setAccentColor(0xFF4444)
          .addTextDisplayComponents(
            new TextDisplayBuilder()
              .setContent(`## <:Cancel:1383102045451456572> Erro\n\nVocê não possui um disco ativo. Use \`/compras\` para adquirir um plano.`)
          );

        return await interaction.editReply({
          components: [errorContainer],
          flags: MessageFlags.IsComponentsV2
        });
      }

      // Buscar informações da VM diretamente do Azure
      const vmInfo = await azureService.getVMInfoByDiskName(userDisk.name);
      
      if (!vmInfo || (vmInfo.status !== 'RUNNING' && vmInfo.status !== 'STARTING')) {
        const errorContainer = new ContainerBuilder()
          .setAccentColor(0xFF4444)
          .addTextDisplayComponents(
            new TextDisplayBuilder()
              .setContent(`## <:Cancel:1383102045451456572> Erro\n\nSua máquina virtual não está ligada. Use \`/criar\` para iniciar sua VM.`)
          );

        return await interaction.editReply({
          components: [errorContainer],
          flags: MessageFlags.IsComponentsV2
        });
      }

      // Verificar se tem IP válido
      if (!vmInfo.publicIp) {
        const errorContainer = new ContainerBuilder()
          .setAccentColor(0xFF4444)
          .addTextDisplayComponents(
            new TextDisplayBuilder()
              .setContent(`## <:Cancel:1383102045451456572> Erro\n\nSua máquina virtual não possui um IP válido. Tente reiniciar a VM.`)
          );

        return await interaction.editReply({
          components: [errorContainer],
          flags: MessageFlags.IsComponentsV2
        });
      }

      const azureIP = vmInfo.publicIp;
      
      try {
      } catch (error) {
        if (error.statusCode === 404) {
          console.warn('Recurso não encontrado no Azure:', error.message);
          const errorContainer = new ContainerBuilder()
            .setAccentColor(0xFF4444)
            .addTextDisplayComponents(
              new TextDisplayBuilder()
                .setContent(`## <:Cancel:1383102045451456572> Erro\n\nRecurso não encontrado no Azure.`)
            );

          return await interaction.editReply({
            components: [errorContainer],
            flags: MessageFlags.IsComponentsV2
          });
        } else {
          console.error('Erro ao obter IP público:', error);
          const errorContainer = new ContainerBuilder()
            .setAccentColor(0xFF4444)
            .addTextDisplayComponents(
              new TextDisplayBuilder()
                .setContent(`## <:Cancel:1383102045451456572> Erro\n\nFalha ao verificar o status da máquina virtual no Azure.`)
            );

          return await interaction.editReply({
            components: [errorContainer],
            flags: MessageFlags.IsComponentsV2
          });
        }
      }

      // Preparar payload da requisição
      const payload = {
        pin: pin.trim(),
        name: `ncg-${userName}`
      };

      // Fazer requisição POST para a API
      try {
        const response = await axios.post(`https://${azureIP}:47990/api/pin`, payload, {
          auth: {
            username: process.env.PIN_API_USERNAME || 'aurora',
            password: process.env.PIN_API_PASSWORD || 'aurora'
          },
          timeout: 10000, // 10 segundos de timeout
          headers: {
            'Content-Type': 'application/json'
          },
          httpsAgent: new (require('https').Agent)({
            rejectUnauthorized: false // Ignorar certificados SSL auto-assinados
          })
        });

        // Sucesso na requisição - Container V2
        const successContainer = new ContainerBuilder()
          .setAccentColor(0x00FF00)
          .addTextDisplayComponents(
            new TextDisplayBuilder()
              .setContent(`## <:Check:1383102071611588680> PIN Enviado com Sucesso!\n\nSeu PIN foi enviado para a máquina virtual com êxito.`)
          )
          .addSeparatorComponents(new SeparatorBuilder())
          .addTextDisplayComponents(
            new TextDisplayBuilder()
              .setContent(`### <:recrut2:1407825600999063574> Detalhes do Envio\n\n• <:wVpn:1384547173370171467> **PIN:** \`${pin}\`\n• <:PC:1383102267187658813> **Máquina:** \`${vmInfo.name}\`\n• <:IP:1383102226251382924> **IP:** \`${azureIP}\`\n• <:User:1383102390944927876> **Nome:** \`ncg-${userName}\``)
          );

        await interaction.editReply({
          components: [successContainer],
          flags: MessageFlags.IsComponentsV2
        });

      } catch (apiError) {
        console.error('Erro na requisição para API PIN:', apiError);
        
        let errorTitle = '## <:Cancel:1383102045451456572> Erro ao Enviar PIN';
        let errorDescription = 'Falha ao enviar PIN para a máquina virtual.';
        let errorDetails = '';
        
        if (apiError.code === 'ENOTFOUND' || apiError.code === 'ECONNREFUSED') {
          errorDetails = '🔌 **Motivo:** Não foi possível conectar com o serviço PIN.';
        } else if (apiError.response) {
          errorDetails = `📡 **Status:** ${apiError.response.status}`;
          if (apiError.response.data) {
            errorDetails += `\n📝 **Detalhes:** \`${JSON.stringify(apiError.response.data)}\``;
          }
        } else if (apiError.code === 'ECONNABORTED') {
          errorDetails = '⏱️ **Motivo:** Timeout na conexão.';
        }

        const errorContainer = new ContainerBuilder()
          .setAccentColor(0xFF4444)
          .addTextDisplayComponents(
            new TextDisplayBuilder()
              .setContent(`${errorTitle}\n\n${errorDescription}`)
          );

        if (errorDetails) {
          errorContainer
            .addSeparatorComponents(new SeparatorBuilder())
            .addTextDisplayComponents(
              new TextDisplayBuilder()
                .setContent(`### 🔍 Informações Adicionais\n\n${errorDetails}`)
            );
        }

        await interaction.editReply({
          components: [errorContainer],
          flags: MessageFlags.IsComponentsV2
        });
      }

    } catch (error) {
      console.error('Erro no comando /pin:', error);
      
      const errorContainer = new ContainerBuilder()
        .setAccentColor(0xFF4444)
        .addTextDisplayComponents(
          new TextDisplayBuilder()
            .setContent(`## <:Cancel:1383102045451456572> Erro Interno\n\nFalha ao processar o comando PIN. Tente novamente mais tarde.`)
        );
      
      if (interaction.deferred) {
        await interaction.editReply({ 
          components: [errorContainer],
          flags: MessageFlags.IsComponentsV2
        });
      } else {
        await interaction.reply({ 
          components: [errorContainer],
          flags: MessageFlags.IsComponentsV2 | MessageFlags.Ephemeral
        });
      }
    }
  }
};
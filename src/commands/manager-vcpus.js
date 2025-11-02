const { SlashCommandBuilder, EmbedBuilder } = require('discord.js');
const { prisma } = require('../database');
const azureService = require('../services/azureService');
const adminLogger = require('../services/adminLogger');
const emojis = require('../config/emojis.json');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('manager-vcpus')
    .setDescription('[EQUIPE] Gerencia as vCPUs de um usuário')
    .setDMPermission(true)
    .addStringOption(option =>
      option.setName('id')
        .setDescription('ID do usuário Discord')
        .setRequired(true)
    )
    .addIntegerOption(option =>
      option.setName('vcpus')
        .setDescription('Número de vCPUs')
        .setRequired(true)
        .addChoices(
          // T4 SKUs
          { name: '4 vCPUs - Standard_NC4as_T4_v3 (T4)', value: 4 },
          { name: '8 vCPUs - Standard_NC8as_T4_v3 (T4)', value: 8 },
          { name: '16 vCPUs - Standard_NC16as_T4_v3 (T4)', value: 16 },
          // A10 SKUs
          { name: '6 vCPUs - Standard_NV6ads_A10_v5 (A10)', value: 6 },
          { name: '12 vCPUs - Standard_NV12ads_A10_v5 (A10)', value: 12 },
          { name: '36 vCPUs - Standard_NV36ads_A10_v5 (A10)', value: 36 }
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
    const newVcpus = interaction.options.getInteger('vcpus');

    try {
      await interaction.deferReply({ ephemeral: true });

      // Buscar o usuário e seus discos
      const user = await prisma.user.findUnique({
        where: { discordId: userId },
        include: {
          disks: {
            where: { isActive: true },
            orderBy: { createdAt: 'desc' }
          }
        }
      });

      if (!user) {
        const embed = new EmbedBuilder()
          .setColor('#FF8C00')
          .setTitle(`${emojis.warning} Usuário Não Encontrado`)
          .setDescription(`Usuário com ID \`${userId}\` não foi encontrado no banco de dados.`)
          .setTimestamp();
        
        return await interaction.editReply({ embeds: [embed] });
      }

      if (user.disks.length === 0) {
        const embed = new EmbedBuilder()
          .setColor('#FF8C00')
          .setTitle(`${emojis.warning} Nenhum Disco Ativo`)
          .setDescription(`O usuário <@${userId}> não possui discos ativos.`)
          .setTimestamp();
        
        return await interaction.editReply({ embeds: [embed] });
      }

      // Pegar o disco mais recente (assumindo que é o ativo)
      const disk = user.disks[0];
      const oldVcpus = disk.vCpus;

      // Verificar se já possui esse número de vCPUs
      if (oldVcpus === newVcpus) {
        const embed = new EmbedBuilder()
          .setColor('#FFD700')
          .setTitle(`${emojis.info} Sem Alterações`)
          .setDescription(`O disco **${disk.name}** já possui **${newVcpus} vCPUs** configuradas.`)
          .addFields(
            { name: `${emojis.user} Usuário`, value: `<@${userId}>`, inline: true },
            { name: `${emojis.disk} Disco`, value: disk.name, inline: true },
            { name: `${emojis.cpu} vCPUs Atuais`, value: `${oldVcpus} vCPUs`, inline: true }
          )
          .setTimestamp();
        
        return await interaction.editReply({ embeds: [embed] });
      }

      // Função para mapear vCPUs para SKU do Azure
      const getVMSkuByvCpus = (vcpus) => {
        const skuMap = {
          4: 'Standard_NC4as_T4_v3',
          8: 'Standard_NC8as_T4_v3',
          16: 'Standard_NC16as_T4_v3',
          6: 'Standard_NV6ads_A10_v5',
          12: 'Standard_NV12ads_A10_v5',
          36: 'Standard_NV36ads_A10_v5'
        };
        return skuMap[vcpus] || 'Standard_NC4as_T4_v3';
      };

      // Verificar se há VM ativa no Azure
      let vmInfo = null;
      let vmDeletada = false;
      
      try {
        vmInfo = await azureService.getVMInfoByDiskName(disk.name);
        if (vmInfo) {
          console.log(`[MANAGER-VCPUS] VM encontrada anexada ao disco: ${vmInfo.azureVmName}, status: ${vmInfo.status}`);
          
          // Informar que a VM será deletada
          const progressEmbed = new EmbedBuilder()
            .setColor('#FFD700')
            .setTitle(`${emojis.loading} Preparando Alteração de vCPUs`)
            .setDescription([
              `Uma máquina virtual está anexada ao disco **${disk.name}**.`,
              ``,
              `**VM:** ${vmInfo.azureVmName}`,
              `**Status:** ${vmInfo.status}`,
              `**vCPUs Atuais:** ${oldVcpus}`,
              `**Novas vCPUs:** ${newVcpus}`,
              `**Nova SKU:** ${getVMSkuByvCpus(newVcpus)}`,
              ``,
              `A VM será deletada para aplicar a nova configuração de vCPUs...`
            ].join('\n'))
            .setTimestamp();
          
          await interaction.editReply({ embeds: [progressEmbed] });
          
          // Deletar a VM
          try {
            await azureService.deleteVirtualMachine(vmInfo.azureVmName);
            vmDeletada = true;
            console.log(`[MANAGER-VCPUS] VM ${vmInfo.azureVmName} deletada com sucesso`);
            
            // Aguardar um pouco para garantir que a VM foi completamente deletada
            await new Promise(resolve => setTimeout(resolve, 10000)); // 10 segundos
            
          } catch (deleteError) {
            console.error(`[MANAGER-VCPUS] Erro ao deletar VM:`, deleteError);
            const embed = new EmbedBuilder()
              .setColor('#FF0000')
              .setTitle(`${emojis.error} Erro ao Deletar VM`)
              .setDescription([
                `Não foi possível deletar a máquina virtual **${vmInfo.azureVmName}**.`,
                ``,
                `**Erro:** ${deleteError.message}`,
                ``,
                `Tente deletar a VM manualmente antes de alterar as vCPUs.`
              ].join('\n'))
              .setTimestamp();
            
            return await interaction.editReply({ embeds: [embed] });
          }
        }
      } catch (error) {
        console.log('[MANAGER-VCPUS] Erro ao verificar VM (pode não existir):', error.message);
        // Continuar mesmo se não conseguir verificar a VM
      }

      // Atualizar o disco no banco de dados
      const updatedDisk = await prisma.disk.update({
        where: { id: disk.id },
        data: { vCpus: newVcpus }
      });

      // Log da ação
      const logData = {
        'Usuário ID': userId,
        'Disco ID': disk.id,
        'Nome do Disco': disk.name,
        'vCPUs Anterior': oldVcpus,
        'Novas vCPUs': newVcpus,
        'Nova SKU': getVMSkuByvCpus(newVcpus)
      };
      
      if (vmDeletada) {
        logData['VM Deletada'] = `${vmInfo.azureVmName} - VM automaticamente deletada`;
      }

      await adminLogger.logCommand('manager-vcpus', interaction.user, userId, logData, true);

      // Criar embed de confirmação
      const embed = new EmbedBuilder()
        .setColor('#00FF00')
        .setTitle(`${emojis.success} vCPUs Alteradas com Sucesso`)
        .setDescription(`As vCPUs do disco **${disk.name}** foram alteradas com sucesso!`)
        .addFields(
          { name: `${emojis.user} Usuário`, value: `<@${userId}>`, inline: true },
          { name: `${emojis.disk} Disco`, value: disk.name, inline: true },
          { name: `${emojis.calendar} Validade`, value: `<t:${Math.floor(disk.validUntil.getTime() / 1000)}:F>`, inline: false },
          { name: `${emojis.cpu} Alteração de vCPUs`, value: `${oldVcpus} → **${newVcpus}** vCPUs`, inline: true },
          { name: `${emojis.azure} Nova SKU Azure`, value: `\`${getVMSkuByvCpus(newVcpus)}\``, inline: true }
        )
        .setTimestamp()
        .setFooter({ text: `Alterado por ${interaction.user.tag}` });

      // Adicionar campo sobre VM deletada se aplicável
      if (vmDeletada) {
        embed.addFields({
          name: `${emojis.warning} VM Deletada`,
          value: `A VM **${vmInfo.azureVmName}** foi automaticamente deletada. Uma nova VM será criada com a nova configuração quando o usuário usar o comando \`/associar\`.`,
          inline: false
        });
      }

      await interaction.editReply({ embeds: [embed] });

      // Avisar sobre necessidade de recriar VM
      setTimeout(async () => {
        await interaction.followUp({
          content: [
            `${emojis.info} **Informação Importante:**`,
            ``,
            `As alterações de vCPUs foram aplicadas no banco de dados.`,
            `${vmDeletada ? 'A VM existente foi deletada automaticamente.' : ''}`,
          ].join('\n'),
          ephemeral: true
        });
      }, 2000);

    } catch (error) {
      console.error('Erro ao alterar vCPUs:', error);
      
      await adminLogger.logCommand('manager-vcpus', interaction.user, userId, {
        'Erro': error.message,
        'Novas vCPUs Tentadas': newVcpus
      }, false);

      const embed = new EmbedBuilder()
        .setColor('#FF0000')
        .setTitle(`${emojis.error} Erro ao Alterar vCPUs`)
        .setDescription(`Ocorreu um erro ao tentar alterar as vCPUs:\n\`\`\`${error.message}\`\`\``)
        .setTimestamp();

      await interaction.editReply({ embeds: [embed] });
    }
  },
};
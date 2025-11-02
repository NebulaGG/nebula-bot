const { SlashCommandBuilder, EmbedBuilder } = require('discord.js');
const { prisma } = require('../database');
const azureService = require('../services/azureService');
const adminLogger = require('../services/adminLogger');
const emojis = require('../config/emojis.json');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('edit-disk')
    .setDescription('[EQUIPE] Edita um disco existente de um usuário')
    .setDMPermission(true)
    .addStringOption(option =>
      option.setName('id')
        .setDescription('ID do usuário Discord')
        .setRequired(true)
    )
    .addIntegerOption(option =>
      option.setName('size')
        .setDescription('Novo tamanho do disco em GB (mínimo 256GB)')
        .setRequired(false)
        .setMinValue(256)
        .setMaxValue(10240)
    )
    .addIntegerOption(option =>
      option.setName('vcpus')
        .setDescription('Número de vCPUs (4, 8 ou 16)')
        .setRequired(false)
        .addChoices(
          { name: '4 vCPUs - Standard_NC4as_T4_v3', value: 4 },
          { name: '8 vCPUs - Standard_NC8as_T4_v3', value: 8 },
          { name: '16 vCPUs - Standard_NC16as_T4_v3', value: 16 },
          // A10
          { name: '6 vCPUs - Standard_NV6ads_A10_v5', value: 6 },
          { name: '12 vCPUs - Standard_NV12ads_A10_v5', value: 12 },
          { name: '36 vCPUs - Standard_NV36ads_A10_v5', value: 36 }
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
          .setColor('#ffffff')
          .setTitle(`<:xsAlert:1407828867514896525> Acesso Negado`)
          .setDescription('Você não tem permissão para usar este comando.')
          .setTimestamp();
        
        return await interaction.reply({ embeds: [embed], ephemeral: true });
      }
    } catch (error) {
      console.error('Erro ao verificar permissões:', error);
      const embed = new EmbedBuilder()
        .setColor('#ffffff')
        .setTitle(`<:xsAlert:1407828867514896525> Erro`)
        .setDescription('Erro ao verificar permissões.')
        .setTimestamp();
      
      return await interaction.reply({ embeds: [embed], ephemeral: true });
    }

    const userId = interaction.options.getString('id');
    const newSize = interaction.options.getInteger('size');
    const newVcpus = interaction.options.getInteger('vcpus');

    // Validar tamanho se fornecido
    if (newSize && newSize < 256) {
      const errorEmbed = new EmbedBuilder()
        .setTitle(`<:xsAlert:1407828867514896525>Tamanho Inválido`)
        .setDescription('O tamanho mínimo do disco é 256GB.')
        .setColor('#ffffff')
        .setTimestamp();
      
      return interaction.reply({ embeds: [errorEmbed], ephemeral: true });
    }

    // Verificar se pelo menos um parâmetro foi fornecido
    if (!newSize && !newVcpus) {
      return interaction.reply({
        content: `<:xsAlert:1407828867514896525> Você deve especificar pelo menos um parâmetro para editar (size ou vcpus).`,
        ephemeral: true
      });
    }

    try {
      await interaction.deferReply({ ephemeral: true });

      // Buscar o usuário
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
        return interaction.editReply({
          content: `<:xsAlert:1407828867514896525> Usuário não encontrado no banco de dados.`
        });
      }

      if (user.disks.length === 0) {
        return interaction.editReply({
          content: `<:xsAlert:1407828867514896525> Este usuário não possui discos ativos.`
        });
      }

      // Pegar o disco mais recente (assumindo que é o ativo)
      const disk = user.disks[0];

      // Se está tentando alterar o tamanho, verificar se há VM ativa e deletá-la se necessário
      let vmDeletada = false;
      if (newSize && newSize !== disk.sizeGB) {
        // Verificar se há VM ativa no Azure
        try {
          const vmInfo = await azureService.getVMInfoByDiskName(disk.name);
          if (vmInfo) {
            console.log(`[EDIT-DISK] VM encontrada anexada ao disco: ${vmInfo.azureVmName}, status: ${vmInfo.status}`);
            
            // Informar que a VM será deletada
            const progressEmbed = new EmbedBuilder()
              .setTitle(`<a:wLoading:1407829634938175698> Preparando Edição`)
              .setDescription([
                `Uma máquina virtual está anexada ao disco **${disk.name}**.`,
                ``,
                `**VM:** ${vmInfo.azureVmName}`,
                `**Status:** ${vmInfo.status}`,
                ``,
                `A VM será deletada para permitir a edição do disco...`
              ].join('\n'))
              .setColor('#ffffff')
              .setTimestamp();
            
            await interaction.editReply({ embeds: [progressEmbed] });
            
            // Deletar a VM
            try {
              await azureService.deleteVirtualMachine(vmInfo.azureVmName);
              vmDeletada = true;
              console.log(`[EDIT-DISK] VM ${vmInfo.azureVmName} deletada com sucesso`);
              
              // Aguardar um pouco para garantir que a VM foi completamente deletada
              await new Promise(resolve => setTimeout(resolve, 10000)); // 10 segundos
              
            } catch (deleteError) {
              console.error(`[EDIT-DISK] Erro ao deletar VM:`, deleteError);
              return interaction.editReply({
                content: `<:xsAlert:1407828867514896525> **Erro ao deletar VM!**\n\n` +
                        `Não foi possível deletar a máquina virtual **${vmInfo.azureVmName}**.\n\n` +
                        `**Erro:** ${deleteError.message}\n\n` +
                        `Tente deletar a VM manualmente antes de editar o disco.`
              });
            }
          }
        } catch (error) {
          console.log('[EDIT-DISK] Erro ao verificar VM (pode não existir):', error.message);
          // Continuar mesmo se não conseguir verificar a VM
        }
      }

      // Preparar dados para atualização
      const updateData = {};
      const changes = [];

      if (newSize && newSize !== disk.sizeGB) {
        updateData.sizeGB = newSize;
        changes.push(`Tamanho: ${disk.sizeGB}GB → ${newSize}GB`);
      }

      if (newVcpus && newVcpus !== disk.vCpus) {
        updateData.vCpus = newVcpus;
        changes.push(`vCPUs: ${disk.vCpus} → ${newVcpus}`);
      }

      if (Object.keys(updateData).length === 0) {
        return interaction.editReply({
          content: `<:Warning:1383102414025916427> Nenhuma alteração necessária. Os valores especificados já são os atuais.`
        });
      }

      // Atualizar o disco no banco de dados
      const updatedDisk = await prisma.disk.update({
        where: { id: disk.id },
        data: updateData
      });

      // Se alterou o tamanho, aplicar as mudanças no disco do Azure
      if (newSize && newSize !== disk.sizeGB) {
        try {
          // Mostrar progresso da edição do disco
          const diskProgressEmbed = new EmbedBuilder()
            .setTitle(`<a:wLoading:1407829634938175698> Editando Disco no Azure`)
            .setDescription([
              `Alterando o tamanho do disco **${disk.name}**...`,
              ``,
              `**Tamanho atual:** ${disk.sizeGB}GB`,
              `**Novo tamanho:** ${newSize}GB`,
              ``,
              `Este processo pode levar alguns minutos...`
            ].join('\n'))
            .setColor('#ffffff')
            .setTimestamp();
          
          await interaction.editReply({ embeds: [diskProgressEmbed] });

          // Redimensionar o disco no Azure
          console.log(`[EDIT-DISK] Iniciando redimensionamento do disco ${disk.name} de ${disk.sizeGB}GB para ${newSize}GB`);
          await azureService.resizeDisk(disk.name, newSize);
          console.log(`[EDIT-DISK] Disco ${disk.name} redimensionado com sucesso para ${newSize}GB`);
          
        } catch (resizeError) {
          console.error(`[EDIT-DISK] Erro ao redimensionar disco:`, resizeError);
          
          // Reverter alterações no banco de dados se o redimensionamento falhou
          try {
            await prisma.disk.update({
              where: { id: disk.id },
              data: { sizeGB: disk.sizeGB } // Voltar ao tamanho original
            });
          } catch (revertError) {
            console.error(`[EDIT-DISK] Erro ao reverter alterações no banco:`, revertError);
          }
          
          return interaction.editReply({
            content: `<:xsAlert:1407828867514896525> **Erro ao redimensionar disco!**\n\n` +
                    `O disco no Azure não pôde ser redimensionado.\n\n` +
                    `**Erro:** ${resizeError.message}\n\n` +
                    `${vmDeletada ? '⚠️ **Importante:** A VM foi deletada mas o disco não foi redimensionado. Você precisará recriar a VM com o tamanho original.' : ''}`
          });
        }
      }

      // Log da ação
      const logData = {
        'Disco ID': disk.id,
        'Nome do Disco': disk.name,
        'Alterações': Object.entries(updateData).map(([key, value]) => `${key}: ${value}`).join(', ')
      };
      
      if (vmDeletada) {
        logData['VM Deletada'] = 'Sim - VM foi automaticamente deletada para permitir edição';
      }
      
      if (newSize && newSize !== disk.sizeGB) {
        logData['Azure Atualizado'] = `Disco redimensionado de ${disk.sizeGB}GB para ${newSize}GB`;
      }

      await adminLogger.logCommand('edit-disk', interaction.user, userId, logData, true);

      // Criar embed de confirmação
      const embedFields = [
        { name: '<:User:1383102390944927876> Usuário', value: `<@${userId}>`, inline: true },
        { name: '<:Disk:1383102097867669617> Disco', value: disk.name, inline: true },
        { name: '<:recrut2:1407825600999063574> Alterações', value: changes.join('\n'), inline: false }
      ];

      // Adicionar informação sobre VM deletada se aplicável
      if (vmDeletada) {
        embedFields.push({
          name: '<:Warning:1383102414025916427> VM Deletada',
          value: 'A máquina virtual anexada foi automaticamente deletada para permitir a edição do disco.',
          inline: false
        });
      }

      // Adicionar informação sobre edição no Azure se aplicável
      if (newSize && newSize !== disk.sizeGB) {
        embedFields.push({
          name: '<:Check:1383102071611588680> Azure Atualizado',
          value: `O disco foi redimensionado no Azure de ${disk.sizeGB}GB para ${newSize}GB.`,
          inline: false
        });
      }

      const embed = new EmbedBuilder()
        .setTitle(`<:Check:1383102071611588680> Disco Editado com Sucesso`)
        .setColor('#ffffff')
        .addFields(...embedFields)
        .setTimestamp()
        .setFooter({ text: `Editado por ${interaction.user.tag}` });

      await interaction.editReply({ embeds: [embed] });

      // Se alterou vCPUs, avisar sobre necessidade de recriar VM
      if (newVcpus && newVcpus !== disk.vCpus) {
        setTimeout(async () => {
          await interaction.followUp({
            content: `<:Warning:1383102414025916427> **Importante:** As alterações de vCPUs só terão efeito quando uma nova VM for criada. ` +
                    `VMs existentes manterão a configuração anterior até serem recriadas.`,
            ephemeral: true
          });
        }, 2000);
      }

    } catch (error) {
      console.error('Erro ao editar disco:', error);
      
      await adminLogger.logCommand('edit-disk', interaction.user, userId, {
        'Erro': error.message
      }, false);

      const errorEmbed = new EmbedBuilder()
        .setTitle(`<:xsAlert:1407828867514896525> Erro ao Editar Disco`)
        .setDescription(`Ocorreu um erro ao tentar editar o disco:\n\`\`\`${error.message}\`\`\``)
        .setColor('#ffffff')
        .setTimestamp();

      await interaction.editReply({ embeds: [errorEmbed] });
    }
  },
};
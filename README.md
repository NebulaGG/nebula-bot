# Nebula Cloud Gaming - Bot Discord

Bot Discord completo para gerenciamento de máquinas virtuais Azure com GPU (Tesla T4 e A10), sistema de pagamentos via PIX, cupons de desconto, free trial e proteção anti-mineração.

## 🚀 Funcionalidades Principais

### 👥 Comandos Públicos (Usuários)

- `/menu` - Menu interativo com informações da VM e controles (Iniciar, Parar, Reiniciar, Formatar)
- `/pin` - Envia PIN para a máquina virtual via API
- `/compras` - Painel de compras com planos disponíveis e sistema de pagamento PIX
- `/payment` - Gera cobrança PIX com QR Code e verificação automática de pagamento
- `/criar-cupom` - Cria cupom de desconto personalizado (10% OFF)
- `/comissoes` - Visualiza comissões de vendas através de cupons

### 🛠️ Comandos Administrativos (Equipe)

**Gerenciamento de Discos:**
- `/associar` - Associa um disco existente a um usuário com autocomplete de discos disponíveis
- `/desassociar` - Remove associação de disco de um usuário
- `/criar` - Cria novo disco no Azure a partir de snapshot (256GB a 2TB)
- `/edit-disk` - Edita tamanho e vCPUs de disco existente

**Gerenciamento de Recursos:**
- `/manager-vcpus` - Altera vCPUs de um usuário (4, 8, 16 vCPUs para T4 ou 6, 12, 36 vCPUs para A10)
- `/alterar-dias` - Define nova data de validade para disco
- `/aumentar-dias` - Adiciona dias à validade atual do disco
- `/view` - Visualiza informações detalhadas de disco e VM de um usuário

**Manutenção e Limpeza:**
- `/sincronizar` - Limpa recursos órfãos do Azure (VMs, discos, IPs, NICs)
- `/cleanup-azure` - Remove recursos não registrados no banco de dados
- `/clean-dm` - Limpa mensagens DM do bot

**Sistema de Free Trial:**
- `/setar-free-trial` - Configura painel de Free Trial (30 minutos, 4 vCPUs, Tesla T4)

### 🎮 Sistema de Controle de VMs

**Botões Interativos no Menu:**
- 🟢 Iniciar - Cria e inicia VM com disco do usuário
- 🔴 Parar - Para e desaloca VM (preserva disco)
- 🔄 Reiniciar - Reinicia VM em execução
- 🗑️ Formatar - Deleta VM e recria do zero

**Informações em Tempo Real:**
- Status da VM (Iniciando, Em Execução, Parando, Parado)
- IP Público e Privado
- Credenciais de acesso (usuário e senha)
- Tempo de expiração do disco
- Tipo de instância (vCPUs e GPU)

### 💳 Sistema de Pagamentos

**Integração EfiBank (Gerencianet):**
- Geração automática de QR Code PIX
- Botão "Copia e Cola" para código PIX
- Verificação automática de pagamento (polling a cada 15s)
- Atualização em tempo real do status
- Notificação de pagamento aprovado
- Sistema de timeout (15 minutos)

**Planos Disponíveis:**
- Planos mensais com diferentes configurações de vCPUs
- Preços dinâmicos do banco de dados
- Sistema de cupons de desconto (10% OFF)
- Comissões para criadores de cupons

### 🎁 Sistema de Free Trial

**Características:**
- 30 minutos de acesso gratuito
- 4 vCPUs com GPU Tesla T4
- 28GB RAM e 256GB SSD
- Limite de 1 trial por usuário
- Máximo de 5 instâncias simultâneas
- Deleção automática após expiração
- Painel interativo com botão de solicitação

### 🛡️ Sistema Anti-Mineração

**Detecção Automática:**
- Monitoramento de palavras-chave relacionadas a mineração
- Análise de mensagens e embeds
- Extração automática de IP de VMs suspeitas

**Ações Punitivas (8 Etapas):**
1. Obtenção do IP da VM
2. Localização da máquina no Azure
3. Identificação do disco anexado
4. Consulta do proprietário no banco
5. Envio de DM de aviso ao proprietário
6. Remoção do disco do banco de dados
7. Exclusão da VM do Azure
8. Confirmação e log de auditoria completo

### 🔄 Manutenção Automática

**Cron Jobs Configurados:**
- **05:00 e 00:00** - Deleção de todas as VMs
- **A cada 2 horas** - Limpeza de recursos órfãos do Azure
- **A cada 6 horas** - Verificação de discos expirados
- **Diariamente (00:00)** - Limpeza geral completa

**Recursos Gerenciados:**
- VMs (Virtual Machines)
- Discos não anexados
- IPs públicos órfãos
- NICs (Network Interface Cards) órfãos
- Discos expirados no banco de dados

### 📊 Monitoramento em Tempo Real

**Canais de Voz Automáticos:**
- Contador de subscribers ativos
- Contador de VMs ativas no Azure
- Atualização automática a cada 5 minutos

**Logs Detalhados:**
- Logs de manutenção (`maintenance.log`)
- Logs anti-mineração (`anti-mining.log`)
- Logs gerais do bot (`bot.log`)
- Logs de ações administrativas

## 📋 Pré-requisitos

- Node.js 18+
- Conta Azure com permissões de criação de recursos
- Bot Discord configurado
- Banco de dados Neon PostgreSQL (migrado do Supabase)
- Conta EfiBank (Gerencianet) para pagamentos PIX
- Certificado EFI (.p12 e .pem)

## 🛠️ Instalação

1. **Clone o repositório**:
```bash
git clone <repository-url>
cd aurora-azure
```

2. **Instale as dependências**:
```bash
npm install
```

3. **Configure as variáveis de ambiente**:
```bash
cp .env.example .env
```

Edite o arquivo `.env` com suas credenciais.

4. **Configure o banco de dados**:
```bash
npx prisma generate
npx prisma db push
```

5. **Inicie o bot**:
```bash
npm start
```

## ⚙️ Configuração

### Discord

1. Crie um bot em [Discord Developer Portal](https://discord.com/developers/applications)
2. Copie o token, client ID e configure as permissões
3. Adicione o bot ao seu servidor
4. Configure o ID do servidor e cargo de administrador

### Azure

1. Crie um Service Principal:
```bash
az ad sp create-for-rbac --name "aurora-bot" --role="Contributor"
```

2. Configure os recursos necessários:
   - Resource Group
   - Virtual Network (VNET)
   - Subnet
   - Snapshot base para criação de discos

### Neon Database

1. Crie um projeto em [Neon](https://neon.tech)
2. Copie a string de conexão PostgreSQL
3. Configure a variável `DATABASE_URL` no `.env`

### EfiBank (Gerencianet)

1. Crie uma conta em [EfiBank](https://sejaefi.com.br)
2. Gere as credenciais de API (Client ID e Client Secret)
3. Faça upload do certificado digital (.p12)
4. Converta o certificado para formato PEM se necessário
5. Configure as variáveis EFI no `.env`

## 📁 Estrutura do Projeto

```
src/
├── commands/              # Comandos slash
│   ├── associar.js        # Associar disco a usuário
│   ├── desassociar.js     # Remover associação de disco
│   ├── criar.js           # Criar novo disco no Azure
│   ├── edit-disk.js       # Editar disco existente
│   ├── manager-vcpus.js   # Gerenciar vCPUs
│   ├── alterar-dias.js    # Alterar data de validade
│   ├── aumentar-dias.js   # Adicionar dias de validade
│   ├── view.js            # Visualizar informações de usuário
│   ├── menu.js            # Menu interativo de controle
│   ├── pin.js             # Enviar PIN para VM
│   ├── payment.js         # Sistema de pagamento PIX
│   ├── compras.js         # Painel de compras
│   ├── criar-cupom.js     # Criar cupom de desconto
│   ├── comissoes.js       # Visualizar comissões
│   ├── setar-free-trial.js # Configurar Free Trial
│   ├── sincronizar.js     # Sincronizar recursos Azure
│   ├── cleanup-azure.js   # Limpar recursos órfãos
│   └── clean-dm.js        # Limpar mensagens DM
├── events/                # Eventos do Discord
│   ├── ready.js           # Bot pronto
│   ├── interactionCreate.js # Interações (botões/comandos)
│   └── antiMiningMonitor.js # Monitor anti-mineração
├── services/              # Serviços
│   ├── azureService.js    # Gerenciamento Azure
│   ├── maintenanceService.js # Manutenção automática
│   ├── antiMiningService.js  # Sistema anti-mineração
│   ├── freeTrialService.js   # Gerenciamento Free Trial
│   ├── comprasService.js     # Processamento de compras
│   ├── subscriberCountService.js # Contador de subscribers
│   ├── activeVMService.js    # Contador de VMs ativas
│   └── adminLogger.js        # Logs administrativos
├── functions/             # Funções auxiliares
│   └── efi/               # Integração EfiBank
│       └── efiUtilsVercel.js # Utilitários PIX
├── handlers/              # Handlers
│   └── freeTrialHandler.js # Handler Free Trial
├── database/              # Banco de dados
│   ├── schema.prisma      # Schema Prisma
│   └── index.js           # Cliente Prisma
├── config/                # Configurações
│   └── emojis.json        # Emojis customizados
├── utils/                 # Utilitários
│   ├── nameUtils.js       # Utilitários de nome
│   └── qrCodeGenerator.js # Gerador de QR Code
├── certs/                 # Certificados
│   └── ADICIONAR-CERTIFICADO-EFI.md
└── index.js               # Ponto de entrada
```

## 🔧 Comandos NPM

- `npm start` - Inicia o bot em produção
- `npm run dev` - Inicia em modo desenvolvimento
- `npm run db:generate` - Gera cliente Prisma
- `npm run db:push` - Aplica mudanças no banco
- `npm run db:studio` - Abre Prisma Studio
- `npm run db:migrate` - Cria nova migration

## 🔐 Permissões

### Discord
- Enviar mensagens
- Usar comandos slash
- Gerenciar mensagens
- Adicionar reações
- Ver histórico de mensagens
- Ler membros do servidor
- Gerenciar canais de voz (para contadores)
- Enviar mensagens privadas (DMs)

### Azure
- Contributor no Resource Group
- Permissões para criar/deletar VMs
- Permissões para gerenciar discos
- Permissões para gerenciar IPs públicos
- Permissões para gerenciar NICs
- Permissões para criar snapshots
- Acesso à Virtual Network e Subnet

## 📊 Monitoramento e Logs

### Arquivos de Log
- `bot.log` - Logs gerais do bot
- `maintenance.log` - Logs de manutenção automática
- `anti-mining.log` - Logs do sistema anti-mineração
- Console - Logs em tempo real

### Banco de Dados
- Tabela `MaintenanceLog` - Histórico de manutenções
- Tabela `Purchase` - Histórico de compras
- Tabela `Cupom` - Cupons de desconto
- Tabela `FreeTrial` - Registros de Free Trial

### Canais de Voz
- Canal de contagem de subscribers
- Canal de contagem de VMs ativas
- Atualização automática a cada 5 minutos

## 🚨 Troubleshooting

### Bot não inicia
- Verifique todas as variáveis de ambiente no `.env`
- Confirme as credenciais Azure (Service Principal)
- Teste a conexão com o banco de dados Neon
- Verifique se o token do Discord está correto

### Comandos não funcionam
- Verifique permissões do bot no servidor
- Confirme IDs do servidor e cargo de admin
- Verifique se os comandos foram registrados globalmente
- Consulte os logs de erro no console

### VMs não criam
- Verifique cotas Azure na região (brazilsouth)
- Confirme configurações de VNET e Subnet
- Verifique se o snapshot base existe
- Confirme que o disco está disponível (não anexado)

### Pagamentos PIX não funcionam
- Verifique credenciais EfiBank (Client ID e Secret)
- Confirme que o certificado está correto (.p12 ou .pem)
- Teste a conexão com a API da EfiBank
- Verifique logs de erro no console

### Free Trial não funciona
- Verifique limite de 5 instâncias simultâneas
- Confirme que o usuário não usou o trial antes
- Verifique se há recursos Azure disponíveis
- Consulte logs do `freeTrialService`

### Sistema Anti-Mineração
- Verifique logs em `anti-mining.log`
- Confirme que o IP da VM está correto
- Verifique se o disco está registrado no banco
- Consulte o ID de execução para auditoria

## 📝 Recursos Avançados

### Sistema de Cupons
- Criação automática de cupons personalizados
- 10% de desconto em todas as compras
- Sistema de comissões para criadores de cupons
- Rastreamento de vendas por cupom

### Autocomplete Inteligente
- Listagem de discos disponíveis no Azure
- Indicadores visuais (🟢 Disponível, 🔴 Anexado)
- Filtro por nome de disco
- Informações de anexação à VM

### Components V2 (Discord)
- Containers modernos com accent color
- Text displays formatados
- Sections com botões acessórios
- Separadores visuais
- Melhor experiência de usuário

### Verificação de Pagamento
- Polling automático a cada 15 segundos
- Verificações extras nos primeiros 5 minutos
- Timeout de 15 minutos
- Atualização em tempo real do status
- Notificação automática de aprovação

### Gestão de Recursos Azure
- Limpeza automática de recursos órfãos
- Detecção de VMs não registradas
- Remoção de IPs públicos não utilizados
- Limpeza de NICs órfãos
- Sincronização banco de dados ↔ Azure

## 🔄 Backup e Recuperação

### Discos
- Discos são preservados durante manutenção
- Snapshots servem como backup base
- Discos expirados são desativados, não deletados
- Possibilidade de reativação manual

### Banco de Dados
- Neon PostgreSQL com backup automático
- Histórico completo de transações
- Logs de auditoria de todas as ações
- Migrations versionadas com Prisma

### Logs
- Rotação automática de logs
- Logs estruturados em JSON
- Timestamps precisos
- Rastreamento de execução com IDs únicos

## 📞 Suporte e Contato

### Para Suporte Técnico:
1. Verifique os logs (`bot.log`, `maintenance.log`, `anti-mining.log`)
2. Consulte a documentação Azure
3. Verifique status do Neon Database
4. Revise configurações do Discord
5. Teste credenciais EfiBank
6. Consulte IDs de execução para auditoria

### Recursos Úteis:
- [Documentação Azure](https://docs.microsoft.com/azure)
- [Documentação Discord.js](https://discord.js.org)
- [Documentação Prisma](https://www.prisma.io/docs)
- [API EfiBank](https://dev.efipay.com.br)
- [Neon Database](https://neon.tech/docs)

## 🎯 Características Técnicas

### Tecnologias Utilizadas
- **Node.js 18+** - Runtime JavaScript
- **Discord.js v14** - Biblioteca Discord com Components V2
- **Prisma ORM** - ORM para PostgreSQL
- **Azure SDK** - Gerenciamento de recursos Azure
- **Winston** - Sistema de logs estruturados
- **Node-cron** - Agendamento de tarefas
- **Axios** - Cliente HTTP para APIs
- **QRCode** - Geração de QR Codes PIX

### Arquitetura
- **Event-driven** - Baseado em eventos do Discord
- **Modular** - Comandos e serviços separados
- **Async/Await** - Código assíncrono moderno
- **Error Handling** - Tratamento robusto de erros
- **Logging** - Sistema completo de auditoria
- **Cron Jobs** - Manutenção automática agendada

### Segurança
- Variáveis de ambiente para credenciais
- Certificados SSL para EfiBank
- Service Principal do Azure
- Validação de permissões por cargo
- Sistema anti-mineração com auditoria
- Logs de todas as ações administrativas

## 📄 Licença

Este projeto está sob licença MIT. Veja o arquivo LICENSE para mais detalhes.
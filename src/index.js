require('dotenv').config();
const { Client, GatewayIntentBits, Collection, REST, Routes, Partials } = require('discord.js');
const { connectDatabase } = require('./database');
const maintenanceService = require('./services/maintenanceService');
const azureCleanupService = require('../scripts/azure-cleanup');
const freeTrialService = require('./services/freeTrialService');
const subscriberCountService = require('./services/subscriberCountService');
const activeVMService = require('./services/activeVMService');
const winston = require('winston');
const fs = require('fs');
const path = require('path');

// Configuração do logger
const logger = winston.createLogger({
  level: process.env.LOG_LEVEL || 'info',
  format: winston.format.combine(
    winston.format.timestamp(),
    winston.format.json()
  ),
  transports: [
    new winston.transports.Console({
      format: winston.format.combine(
        winston.format.colorize(),
        winston.format.simple()
      )
    }),
    new winston.transports.File({ filename: 'bot.log' })
  ]
});

// Criar cliente Discord
const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.DirectMessages,
    GatewayIntentBits.MessageContent,
    GatewayIntentBits.GuildMembers // Necessário para ler membros e seus cargos
  ],
  partials: [Partials.Channel] // Necessário para DMs
});

// Definir client global para uso em outros módulos
global.discordClient = client;

// Collections para comandos
client.commands = new Collection();

// Função para carregar comandos slash
function loadSlashCommands() {
  const commandsPath = path.join(__dirname, 'commands');
  const commandFiles = fs.readdirSync(commandsPath).filter(file => 
    file.endsWith('.js')
  );

  const commands = [];

  for (const file of commandFiles) {
    const filePath = path.join(commandsPath, file);
    const command = require(filePath);
    
    if ('data' in command && 'execute' in command) {
      client.commands.set(command.data.name, command);
      commands.push(command.data.toJSON());
      logger.info(`Comando slash carregado: ${command.data.name}`);
    } else {
      logger.warn(`Comando em ${filePath} está faltando "data" ou "execute"`);
    }
  }

  return commands;
}

// Função para carregar eventos
function loadEvents() {
  const eventsPath = path.join(__dirname, 'events');
  const eventFiles = fs.readdirSync(eventsPath).filter(file => file.endsWith('.js'));

  for (const file of eventFiles) {
    const filePath = path.join(eventsPath, file);
    const event = require(filePath);
    
    if (event.once) {
      client.once(event.name, (...args) => event.execute(...args));
    } else {
      client.on(event.name, (...args) => event.execute(...args));
    }
    
    logger.info(`Evento carregado: ${event.name}`);
  }
}

// Função para registrar comandos slash
async function registerSlashCommands(commands) {
  try {
    const rest = new REST().setToken(process.env.DISCORD_TOKEN);
    
    logger.info('Registrando comandos slash globalmente...');
    
    // Registrar comandos globalmente para funcionarem em DMs
    await rest.put(
      Routes.applicationCommands(process.env.DISCORD_CLIENT_ID),
      { body: commands }
    );
    
    logger.info('Comandos slash registrados globalmente com sucesso!');
    logger.info('Os comandos agora funcionarão em DMs e servidores.');
  } catch (error) {
    logger.error('Erro ao registrar comandos slash:', error);
  }
}

// Event: Bot pronto
client.once('ready', async () => {
  logger.info(`Bot logado como ${client.user.tag}`);
  logger.info(`Servidor alvo: ${process.env.DISCORD_GUILD_ID}`);
  logger.info(`Cargo de admin: ${process.env.DISCORD_ADMIN_ROLE_ID}`);
  
  // Conectar ao banco de dados
  try {
    await connectDatabase();
    logger.info('Conectado ao banco de dados');
  } catch (error) {
    logger.error('Erro ao conectar ao banco de dados:', error);
    process.exit(1);
  }
  
  // Iniciar serviço de manutenção
  try {
    maintenanceService.start();
    logger.info('Serviço de manutenção iniciado');
  } catch (error) {
    logger.error('Erro ao iniciar serviço de manutenção:', error);
  }
  
  // Iniciar serviço de Free Trial
  try {
    freeTrialService.startCleanupScheduler();
    logger.info('Serviço de Free Trial iniciado');
  } catch (error) {
    logger.error('Erro ao iniciar serviço de Free Trial:', error);
  }
  
  // Iniciar serviço de contagem de subscribers
  try {
    await subscriberCountService.init(client);
    logger.info('Serviço de contagem de subscribers iniciado');
  } catch (error) {
    logger.error('Erro ao iniciar serviço de contagem de subscribers:', error);
  }
  
  // Iniciar serviço de contagem de VMs ativas
  try {
    await activeVMService.init(client);
    logger.info('Serviço de contagem de VMs ativas iniciado');
  } catch (error) {
    logger.error('Erro ao iniciar serviço de contagem de VMs ativas:', error);
  }
  
  logger.info('Bot totalmente inicializado!');
});

// Função para inicializar o bot
async function startBot() {
  try {
    logger.info('Iniciando Aurora Azure Bot...');
    
    // Verificar variáveis de ambiente obrigatórias
    const requiredEnvVars = [
      'DISCORD_TOKEN',
      'DISCORD_CLIENT_ID',
      'DISCORD_GUILD_ID',
      'DISCORD_ADMIN_ROLE_ID',
      'DATABASE_URL',
      'AZURE_SUBSCRIPTION_ID',
      'AZURE_TENANT_ID',
      'AZURE_CLIENT_ID',
      'AZURE_CLIENT_SECRET'
    ];
    
    const missingVars = requiredEnvVars.filter(varName => !process.env[varName]);
    if (missingVars.length > 0) {
      logger.error(`Variáveis de ambiente obrigatórias não encontradas: ${missingVars.join(', ')}`);
      process.exit(1);
    }
    
    // Carregar comandos e eventos
    const slashCommands = loadSlashCommands();
    loadEvents();
    
    // Registrar comandos slash
    await registerSlashCommands(slashCommands);
    
    // Fazer login
    await client.login(process.env.DISCORD_TOKEN);
    
    // Inicializar serviço de limpeza Azure após login
    logger.info('Inicializando serviço de limpeza Azure...');
    await azureCleanupService.initializeDiscord();
    azureCleanupService.startScheduler();
    logger.info('Serviço de limpeza Azure iniciado com sucesso');
    
  } catch (error) {
    logger.error('Erro ao iniciar o bot:', error);
    process.exit(1);
  }
}

// Tratamento de erros não capturados
process.on('unhandledRejection', (reason, promise) => {
  logger.error('Unhandled Rejection at:', promise, 'reason:', reason);
});

process.on('uncaughtException', (error) => {
  logger.error('Uncaught Exception:', error);
  process.exit(1);
});

// Graceful shutdown
process.on('SIGINT', async () => {
  logger.info('Recebido SIGINT, encerrando bot...');
  
  try {
    maintenanceService.stop();
    azureCleanupService.stopScheduler();
    freeTrialService.stopCleanupScheduler();
    subscriberCountService.stop();
    activeVMService.stop();
    await client.destroy();
    logger.info('Bot encerrado com sucesso');
    process.exit(0);
  } catch (error) {
    logger.error('Erro ao encerrar bot:', error);
    process.exit(1);
  }
});

process.on('SIGTERM', async () => {
  logger.info('Recebido SIGTERM, encerrando bot...');
  
  try {
    maintenanceService.stop();
    azureCleanupService.stopScheduler();
    freeTrialService.stopCleanupScheduler();
    subscriberCountService.stop();
    activeVMService.stop();
    await client.destroy();
    logger.info('Bot encerrado com sucesso');
    process.exit(0);
  } catch (error) {
    logger.error('Erro ao encerrar bot:', error);
    process.exit(1);
  }
});

// Iniciar o bot
startBot();

module.exports = client;
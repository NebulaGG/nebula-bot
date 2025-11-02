const { PrismaClient } = require('@prisma/client');

// Configuração do Prisma
const prisma = new PrismaClient({
  log: process.env.NODE_ENV === 'development' ? ['query', 'info', 'warn', 'error'] : ['error'],
});

// Função para conectar ao banco de dados
async function connectDatabase() {
  try {
    await prisma.$connect();
    console.log('✅ Conectado ao banco de dados PostgreSQL via Prisma');
    return true;
  } catch (error) {
    console.error('❌ Erro ao conectar ao banco de dados:', error);
    return false;
  }
}

// Função para desconectar do banco de dados
async function disconnectDatabase() {
  try {
    await prisma.$disconnect();
    console.log('✅ Desconectado do banco de dados');
  } catch (error) {
    console.error('❌ Erro ao desconectar do banco de dados:', error);
  }
}

// Função para verificar se um usuário existe
async function findOrCreateUser(discordId) {
  try {
    let user = await prisma.user.findUnique({
      where: { discordId },
      include: {
        disks: {
          where: {
            isActive: true,
            validUntil: {
              gte: new Date()
            }
          },

        }
      }
    });

    if (!user) {
      user = await prisma.user.create({
        data: { discordId },
        include: {
          disks: {

          }
        }
      });
    }

    return user;
  } catch (error) {
    console.error('Erro ao buscar/criar usuário:', error);
    throw error;
  }
}

// Função para obter disco ativo do usuário
async function getUserActiveDisk(discordId) {
  try {
    const user = await prisma.user.findUnique({
      where: { discordId },
      include: {
        disks: {
          where: {
            isActive: true,
            validUntil: {
              gte: new Date()
            }
          },

          orderBy: {
            createdAt: 'desc'
          },
          take: 1
        }
      }
    });

    return user?.disks[0] || null;
  } catch (error) {
    console.error('Erro ao buscar disco ativo:', error);
    throw error;
  }
}

// Função para obter disco ativo sem filtrar por status das máquinas
async function getUserActiveDiskForMenu(discordId) {
  try {
    const user = await prisma.user.findUnique({
      where: { discordId },
      include: {
        disks: {
          where: {
            isActive: true,
            validUntil: {
              gte: new Date()
            }
          },
          orderBy: {
            createdAt: 'desc'
          },
          take: 1
        }
      }
    });

    return user?.disks[0] || null;
  } catch (error) {
    console.error('Erro ao buscar disco ativo para menu:', error);
    throw error;
  }
}

module.exports = {
  prisma,
  connectDatabase,
  disconnectDatabase,
  findOrCreateUser,
  getUserActiveDisk,
  getUserActiveDiskForMenu
};
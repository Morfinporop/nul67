import express from 'express';
import http from 'http';
import { Server } from 'socket.io';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: {
    origin: "*",
    methods: ["GET", "POST"]
  }
});

const PORT = process.env.PORT || 3001;

// --- Constants ---
const PHASES = {
  LOBBY: 'ЛОББИ',
  ROLE_DISTRIBUTION: 'РАСПРЕДЕЛЕНИЕ_РОЛЕЙ',
  NIGHT_START: 'НАЧАЛО_НОЧИ',
  NIGHT_MAFIA: 'ХОД_МАФИИ',
  NIGHT_DOCTOR: 'ХОД_ДОКТОРА',
  NIGHT_COMMISSIONER: 'ХОД_КОМИССАРА',
  NIGHT_LOVER: 'ХОД_ЛЮБОВНИЦЫ',
  NIGHT_MANIAC: 'ХОД_МАНЬЯКА',
  NIGHT_RESULTS: 'ИТОГИ_НОЧИ',
  DAY_START: 'РАССВЕТ',
  DAY_DISCUSSION: 'ОБСУЖДЕНИЕ',
  DAY_VOTING: 'ГОЛОСОВАНИЕ',
  DAY_EXECUTION: 'КАЗНЬ',
  GAME_OVER: 'ИГРА_ОКОНЧЕНА'
};

const ROLES = {
  CITIZEN: 'МИРНЫЙ',
  COMMISSIONER: 'КОМИССАР',
  DOCTOR: 'ДОКТОР',
  LOVER: 'ЛЮБОВНИЦА',
  MAFIA: 'МАФИЯ',
  DON: 'ДОН',
  MANIAC: 'МАНЬЯК'
};

const TEAMS = {
  TOWN: 'ГОРОД',
  MAFIA: 'МАФИЯ',
  NEUTRAL: 'НЕЙТРАЛ'
};

// --- Game Classes ---
class Player {
  constructor(socketId, name) {
    this.id = socketId;
    this.name = name;
    this.role = null;
    this.team = null;
    this.alive = true;
    this.connected = true;
    this.lastTargetId = null; // Used for doctor/lover restriction
    this.isReady = false;
  }
}

class Room {
  constructor(id, hostSocketId, hostName) {
    this.id = id;
    this.hostSocketId = hostSocketId;
    this.hostName = hostName;
    this.players = new Map(); // socketId -> Player
    this.settings = {
      mafiaCount: 0, // 0 = auto
      includeCommissioner: true,
      includeDoctor: true,
      includeLover: false,
      includeDon: false,
      includeManiac: false,
      discussionTime: 60,
      votingTime: 30,
      nightTime: 30,
      doctorCanSelfHeal: true,
      doctorCanHealSameConsecutive: false,
      revealRoleOnDeath: true,
      firstNightNoKill: false
    };
    this.state = {
      phase: PHASES.LOBBY,
      round: 0,
      mafiaTarget: null,
      doctorTarget: null,
      commissionerTarget: null,
      loverTarget: null,
      maniacTarget: null,
      mafiaVotes: {}, // voterId -> targetId
      dayVotes: {}, // voterId -> targetId
      nightResults: null,
      eventLog: [],
      winner: null
    };
    this.timer = null;
  }

  addPlayer(socketId, name) {
    if (this.players.size >= 16) return null;
    const player = new Player(socketId, name);
    this.players.set(socketId, player);
    return player;
  }

  removePlayer(socketId) {
    const player = this.players.get(socketId);
    if (player) {
      player.connected = false;
    }
  }

  getAlivePlayers() {
    return Array.from(this.players.values()).filter(p => p.alive);
  }

  getPlayersByRole(role) {
    return Array.from(this.players.values()).filter(p => p.role === role);
  }

  getPlayersByTeam(team) {
    return Array.from(this.players.values()).filter(p => p.team === team);
  }
}

// --- Global State ---
const rooms = new Map(); // roomId -> Room

// --- Utility Functions ---
function emitHostState(room) {
  console.log(`Emitting host state for room ${room.id} to host ${room.hostSocketId}`);
  io.to(room.hostSocketId).emit('host:fullState', {
    ...room,
    players: Object.fromEntries(room.players)
  });
}
function generateRoomId() {
  return Math.random().toString(36).substring(2, 8).toUpperCase();
}

function assignRoles(room) {
  const players = Array.from(room.players.values());
  const playerCount = players.length;
  
  let mafiaCount = room.settings.mafiaCount;
  if (mafiaCount === 0) {
    if (playerCount <= 5) mafiaCount = 1;
    else if (playerCount <= 8) mafiaCount = 2;
    else if (playerCount <= 11) mafiaCount = 3;
    else mafiaCount = 4;
  }

  const rolePool = [];
  
  // Mafia
  let mafiasToAssign = mafiaCount;
  if (room.settings.includeDon && mafiasToAssign > 0) {
    rolePool.push(ROLES.DON);
    mafiasToAssign--;
  }
  for (let i = 0; i < mafiasToAssign; i++) {
    rolePool.push(ROLES.MAFIA);
  }

  // Specials
  if (room.settings.includeCommissioner) rolePool.push(ROLES.COMMISSIONER);
  if (room.settings.includeDoctor) rolePool.push(ROLES.DOCTOR);
  if (room.settings.includeLover) rolePool.push(ROLES.LOVER);
  if (room.settings.includeManiac) rolePool.push(ROLES.MANIAC);

  // Fill rest with Citizens
  while (rolePool.length < playerCount) {
    rolePool.push(ROLES.CITIZEN);
  }

  // Shuffle rolePool
  for (let i = rolePool.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [rolePool[i], rolePool[j]] = [rolePool[j], rolePool[i]];
  }

  // Assign to players
  players.forEach((player, index) => {
    player.role = rolePool[index];
    if (player.role === ROLES.MAFIA || player.role === ROLES.DON) {
      player.team = TEAMS.MAFIA;
    } else if (player.role === ROLES.MANIAC) {
      player.team = TEAMS.NEUTRAL;
    } else {
      player.team = TEAMS.TOWN;
    }
    player.alive = true;
  });
}

function checkWinCondition(room) {
  const alive = room.getAlivePlayers();
  const aliveMafia = alive.filter(p => p.team === TEAMS.MAFIA).length;
  const aliveTown = alive.filter(p => p.team === TEAMS.TOWN).length;
  const aliveManiac = alive.filter(p => p.role === ROLES.MANIAC).length;

  // Town Wins: All Mafia and Maniac are dead
  if (aliveMafia === 0 && aliveManiac === 0) {
    return TEAMS.TOWN;
  }

  // Mafia Wins: Mafia >= Town + Maniac
  if (aliveMafia >= (aliveTown + aliveManiac)) {
    return TEAMS.MAFIA;
  }

  // Maniac Wins: Maniac is last one standing or with one townie
  if (aliveManiac === 1 && aliveMafia === 0 && aliveTown <= 1) {
    return ROLES.MANIAC;
  }

  return null;
}

// --- Socket.IO Handlers ---
io.on('connection', (socket) => {
  console.log('User connected:', socket.id);

  socket.on('host:createRoom', ({ hostName }) => {
    const roomId = generateRoomId();
    const room = new Room(roomId, socket.id, hostName);
    rooms.set(roomId, room);
    socket.join(roomId);
    socket.emit('room:created', { roomId });
    console.log(`Room ${roomId} created by ${hostName}`);
    emitHostState(room);
  });

  socket.on('player:joinRoom', ({ roomId, playerName }) => {
    const room = rooms.get(roomId);
    if (!room) {
      return socket.emit('error', 'Комната не найдена');
    }
    if (room.state.phase !== PHASES.LOBBY) {
      return socket.emit('error', 'Игра уже началась');
    }
    if (room.players.size >= 16) {
      return socket.emit('error', 'Комната переполнена');
    }

    const player = room.addPlayer(socket.id, playerName);
    socket.join(roomId);
    
    io.to(roomId).emit('room:playerJoined', { 
      player: { id: player.id, name: player.name, alive: true, connected: true }
    });
    
    socket.emit('room:joined', { 
      roomId, 
      players: Array.from(room.players.values()).map(p => ({ id: p.id, name: p.name, alive: p.alive, connected: p.connected })),
      settings: room.settings 
    });

    // Notify host
    emitHostState(room);
  });

  socket.on('host:updateSettings', ({ roomId, settings }) => {
    const room = rooms.get(roomId);
    if (!room || room.hostSocketId !== socket.id) return;
    room.settings = { ...room.settings, ...settings };
    io.to(roomId).emit('room:settingsUpdated', room.settings);
  });

  socket.on('host:startGame', ({ roomId }) => {
    const room = rooms.get(roomId);
    if (!room || room.hostSocketId !== socket.id) return;
    if (room.players.size < 4) {
      return socket.emit('error', 'Необходимо минимум 4 игрока');
    }

    assignRoles(room);
    room.state.phase = PHASES.ROLE_DISTRIBUTION;
    room.state.round = 1;
    
    // Send roles privately
    room.players.forEach((player) => {
      const teammates = player.team === TEAMS.MAFIA 
        ? Array.from(room.players.values())
            .filter(p => p.team === TEAMS.MAFIA && p.id !== player.id)
            .map(p => ({ id: p.id, name: p.name }))
        : [];
        
      io.to(player.id).emit('game:roleAssigned', {
        role: player.role,
        team: player.team,
        teammates
      });
    });

    io.to(roomId).emit('game:started');
    emitHostState(room);
  });

  socket.on('host:setPhase', ({ roomId, phase }) => {
    const room = rooms.get(roomId);
    if (!room || room.hostSocketId !== socket.id) return;
    
    room.state.phase = phase;
    
    // Reset choices for new phase if necessary
    if (phase === PHASES.NIGHT_START) {
      room.state.mafiaTarget = null;
      room.state.doctorTarget = null;
      room.state.commissionerTarget = null;
      room.state.loverTarget = null;
      room.state.maniacTarget = null;
      room.state.mafiaVotes = {};
      room.state.dayVotes = {};
    }
    if (phase === PHASES.DAY_VOTING) {
      room.state.dayVotes = {};
    }

    io.to(roomId).emit('game:phaseChanged', { phase, round: room.state.round });
    emitHostState(room);
  });

  socket.on('mafia:chooseTarget', ({ roomId, targetId }) => {
    const room = rooms.get(roomId);
    if (!room) return;
    const player = room.players.get(socket.id);
    if (!player || player.team !== TEAMS.MAFIA || !player.alive) return;
    if (room.state.phase !== PHASES.NIGHT_MAFIA) return;

    room.state.mafiaVotes[socket.id] = targetId;
    
    // Calculate consensus
    const aliveMafiaCount = room.getAlivePlayers().filter(p => p.team === TEAMS.MAFIA).length;
    const voteCounts = {};
    Object.values(room.state.mafiaVotes).forEach(tid => {
      voteCounts[tid] = (voteCounts[tid] || 0) + 1;
    });

    let target = null;
    for (const tid in voteCounts) {
      if (voteCounts[tid] >= aliveMafiaCount / 2) {
        target = tid;
      }
    }
    
    room.state.mafiaTarget = target;
    
    // Update mafia players
    room.getAlivePlayers().filter(p => p.team === TEAMS.MAFIA).forEach(m => {
      io.to(m.id).emit('mafia:voteUpdate', { votes: room.state.mafiaVotes, currentTarget: target });
    });
    
    emitHostState(room);
  });

  socket.on('doctor:chooseTarget', ({ roomId, targetId }) => {
    const room = rooms.get(roomId);
    if (!room) return;
    const player = room.players.get(socket.id);
    if (!player || player.role !== ROLES.DOCTOR || !player.alive) return;
    
    // Check restriction
    if (!room.settings.doctorCanHealSameConsecutive && player.lastTargetId === targetId) {
      return socket.emit('error', 'Нельзя лечить одного и того же дважды подряд');
    }
    if (!room.settings.doctorCanSelfHeal && targetId === socket.id) {
      return socket.emit('error', 'Нельзя лечить самого себя');
    }

    room.state.doctorTarget = targetId;
    player.lastTargetId = targetId;
    socket.emit('doctor:targetConfirmed', { targetId });
    emitHostState(room);
  });

  socket.on('commissioner:chooseTarget', ({ roomId, targetId }) => {
    const room = rooms.get(roomId);
    if (!room) return;
    const player = room.players.get(socket.id);
    if (!player || player.role !== ROLES.COMMISSIONER || !player.alive) return;

    room.state.commissionerTarget = targetId;
    const target = room.players.get(targetId);
    
    let result = 'TOWN';
    if (target.role === ROLES.MAFIA) {
      result = 'МАФИЯ';
    } else {
      result = 'МИРНЫЙ';
    }
    // Don and Maniac appear as TOWN to Commissioner
    
    room.state.commissionerResult = { targetId, targetName: target.name, result };
    socket.emit('commissioner:targetConfirmed', { targetId });
    emitHostState(room);
  });

  socket.on('host:sendCommissionerResult', ({ roomId }) => {
    const room = rooms.get(roomId);
    if (!room || room.hostSocketId !== socket.id) return;
    
    const commissioner = room.getPlayersByRole(ROLES.COMMISSIONER).find(p => p.alive);
    if (commissioner && room.state.commissionerResult) {
      io.to(commissioner.id).emit('commissioner:result', room.state.commissionerResult);
    }
  });

  socket.on('host:confirmNightEnd', ({ roomId }) => {
    const room = rooms.get(roomId);
    if (!room || room.hostSocketId !== socket.id) return;

    // Process Night Results
    let killedIds = [];
    const mafiaTargetId = room.state.mafiaTarget;
    const doctorTargetId = room.state.doctorTarget;
    const maniacTargetId = room.state.maniacTarget;
    
    // First night no kill?
    const isFirstNight = room.state.round === 1;
    const canKill = !(isFirstNight && room.settings.firstNightNoKill);

    if (canKill) {
      if (mafiaTargetId && mafiaTargetId !== doctorTargetId) {
        killedIds.push(mafiaTargetId);
      }
      if (maniacTargetId && maniacTargetId !== doctorTargetId) {
        if (!killedIds.includes(maniacTargetId)) killedIds.push(maniacTargetId);
      }
    }

    const deadPlayers = [];
    killedIds.forEach(id => {
      const p = room.players.get(id);
      if (p) {
        p.alive = false;
        deadPlayers.push({ 
          id: p.id, 
          name: p.name, 
          role: room.settings.revealRoleOnDeath ? p.role : 'UNKNOWN' 
        });
      }
    });

    room.state.nightResults = { deadPlayers };
    room.state.phase = PHASES.DAY_START;
    
    io.to(roomId).emit('game:phaseChanged', { 
      phase: PHASES.DAY_START, 
      round: room.state.round,
      nightResults: room.state.nightResults
    });

    const winner = checkWinCondition(room);
    if (winner) {
      room.state.phase = PHASES.GAME_OVER;
      room.state.winner = winner;
      io.to(roomId).emit('game:over', { winner, players: Array.from(room.players.values()) });
    }

    emitHostState(room);
  });

  socket.on('player:vote', ({ roomId, targetId }) => {
    const room = rooms.get(roomId);
    if (!room) return;
    const player = room.players.get(socket.id);
    if (!player || !player.alive || room.state.phase !== PHASES.DAY_VOTING) return;

    room.state.dayVotes[socket.id] = targetId;
    io.to(roomId).emit('voting:update', { votes: room.state.dayVotes });
    emitHostState(room);
  });

  socket.on('host:executePlayer', ({ roomId, playerId }) => {
    const room = rooms.get(roomId);
    if (!room || room.hostSocketId !== socket.id) return;
    
    const player = room.players.get(playerId);
    if (player) {
      player.alive = false;
      io.to(roomId).emit('player:died', { 
        id: player.id, 
        name: player.name, 
        role: room.settings.revealRoleOnDeath ? player.role : 'НЕИЗВЕСТНО',
        cause: 'КАЗНЬ'
      });
      io.to(roomId).emit('system:message', `Жители города проголосовали за казнь ${player.name}. Он(а) был(а) ${player.role}.`);
    }

    const winner = checkWinCondition(room);
    if (winner) {
      room.state.phase = PHASES.GAME_OVER;
      room.state.winner = winner;
      io.to(roomId).emit('game:over', { winner, players: Array.from(room.players.values()) });
    } else {
      room.state.round++;
      // Wait for host to start next night
    }
    
    emitHostState(room);
  });

  socket.on('player:chatMessage', ({ roomId, message }) => {
    const room = rooms.get(roomId);
    if (!room) return;
    const player = room.players.get(socket.id);
    if (!player) return;

    // Chat visibility logic
    if (room.state.phase === PHASES.NIGHT_MAFIA && player.team === TEAMS.MAFIA && player.alive) {
      // Mafia Chat
      room.getAlivePlayers().filter(p => p.team === TEAMS.MAFIA).forEach(m => {
        io.to(m.id).emit('mafia:chatMessage', { from: player.name, message });
      });
      io.to(room.hostSocketId).emit('mafia:chatMessage', { from: player.name, message });
    } else if (!player.alive) {
      // Dead Chat
      Array.from(room.players.values()).filter(p => !p.alive).forEach(d => {
        io.to(d.id).emit('dead:chatMessage', { from: player.name, message });
      });
      io.to(room.hostSocketId).emit('dead:chatMessage', { from: player.name, message });
    } else if (room.state.phase === PHASES.DAY_DISCUSSION) {
      // Common Chat
      io.to(roomId).emit('day:chatMessage', { from: player.name, message });
    }
  });

  socket.on('disconnect', () => {
    console.log('User disconnected:', socket.id);
    rooms.forEach((room, roomId) => {
      if (room.hostSocketId === socket.id) {
        // Host disconnected
        io.to(roomId).emit('system:message', 'Ведущий отключился. Игра приостановлена.');
      } else if (room.players.has(socket.id)) {
        room.removePlayer(socket.id);
        io.to(roomId).emit('room:playerLeft', socket.id);
        emitHostState(room);
      }
    });
  });
});

// Serve static files from the React app
app.use(express.static(path.join(__dirname, 'dist')));

app.get('/health', (req, res) => {
  res.json({ status: 'ok' });
});

// Фикс для Express 5: используем middleware без указания пути для обработки всех остальных запросов.
// Это самый надежный способ для SPA, избегающий проблем с синтаксисом path-to-regexp v8.
app.use((req, res) => {
  res.sendFile(path.join(__dirname, 'dist', 'index.html'));
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`Server running on port ${PORT}`);
});

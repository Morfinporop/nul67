import React, { useState, useEffect, useRef } from 'react';
import socket from './lib/socket';
import { Phase, Player, GameState } from './types';
import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';
import { motion, AnimatePresence } from 'framer-motion';

function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

// --- Components ---

const Button = React.forwardRef<HTMLButtonElement, React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'primary' | 'secondary' | 'danger' | 'ghost' }>(
  ({ className, variant = 'secondary', ...props }, ref) => {
    const variants = {
      primary: "bg-indigo-600 hover:bg-indigo-500 text-white border-transparent shadow-[0_0_15px_rgba(79,70,229,0.3)]",
      secondary: "bg-zinc-900 border-zinc-800 hover:bg-zinc-800 text-zinc-300",
      danger: "bg-red-950/30 border-red-900/50 hover:bg-red-900/50 text-red-400",
      ghost: "bg-transparent border-transparent hover:bg-zinc-800/50 text-zinc-400"
    };
    
    return (
      <button
        ref={ref}
        className={cn(
          "px-5 py-2.5 rounded-lg border transition-all duration-200 disabled:opacity-50 disabled:cursor-not-allowed font-medium tracking-wide text-sm",
          variants[variant],
          className
        )}
        {...props}
      />
    );
  }
);

const Input = React.forwardRef<HTMLInputElement, React.InputHTMLAttributes<HTMLInputElement>>(
  ({ className, ...props }, ref) => (
    <input
      ref={ref}
      className={cn(
        "px-4 py-2.5 bg-zinc-950 border border-zinc-800 rounded-lg focus:border-indigo-500/50 focus:ring-2 focus:ring-indigo-500/10 outline-none text-zinc-200 transition-all placeholder:text-zinc-600",
        className
      )}
      {...props}
    />
  )
);

const Card = ({ children, className }: { children: React.ReactNode; className?: string }) => (
  <div className={cn("bg-zinc-900/50 backdrop-blur-sm border border-zinc-800/50 rounded-xl overflow-hidden shadow-xl", className)}>
    {children}
  </div>
);

const RoleIcon = ({ role, className }: { role: string; className?: string }) => {
  switch (role) {
    case 'МАФИЯ':
    case 'ДОН':
      return (
        <svg viewBox="0 0 24 24" fill="currentColor" className={cn("w-6 h-6", className)}>
          <path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm0 18c-4.41 0-8-3.59-8-8s3.59-8 8-8 8 3.59 8 8-3.59 8-8 8z" opacity=".2"/>
          <path d="M12 6c-3.31 0-6 2.69-6 6s2.69 6 6 6 6-2.69 6-6-2.69-6-6-6zm0 10c-2.21 0-4-1.79-4-4s1.79-4 4-4 4 1.79 4 4-1.79 4-4 4z"/>
        </svg>
      );
    case 'ДОКТОР':
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className={cn("w-6 h-6", className)}>
          <path d="M19 14v5a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2v-5M12 3v18M3 12h18" />
        </svg>
      );
    case 'КОМИССАР':
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className={cn("w-6 h-6", className)}>
          <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
          <path d="M12 8v4M12 16h.01" />
        </svg>
      );
    default:
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className={cn("w-6 h-6 opacity-30", className)}>
          <circle cx="12" cy="12" r="10" />
        </svg>
      );
  }
};

// --- Main App ---

export default function App() {
  const [view, setView] = useState<'HOME' | 'LOBBY' | 'GAME' | 'HOST'>('HOME');
  const [name, setName] = useState('');
  const [roomId, setRoomId] = useState('');
  const [players, setPlayers] = useState<Player[]>([]);
  const [me, setMe] = useState<Player | null>(null);
  const [gameState, setGameState] = useState<GameState>({ phase: 'ЛОББИ', round: 0 });
  const [messages, setMessages] = useState<{ from: string; message: string; type?: string }[]>([]);
  const [mafiaVotes, setMafiaVotes] = useState<Record<string, string>>({});
  const [dayVotes, setDayVotes] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [hostState, setHostState] = useState<any>(null);

  useEffect(() => {
    socket.on('room:created', ({ roomId }) => {
      setRoomId(roomId);
      setView('HOST');
    });

    socket.on('room:joined', ({ roomId, players }) => {
      setRoomId(roomId);
      setPlayers(players);
      setView('LOBBY');
    });

    socket.on('room:playerJoined', ({ player }) => {
      setPlayers(prev => [...prev.filter(p => p.id !== player.id), player]);
    });

    socket.on('room:playerLeft', (playerId) => {
      setPlayers(prev => prev.map(p => p.id === playerId ? { ...p, connected: false } : p));
    });

    socket.on('game:started', () => {
      setView('GAME');
    });

    socket.on('game:roleAssigned', (roleData) => {
      setMe(prev => ({ ...prev!, ...roleData }));
    });

    socket.on('game:phaseChanged', ({ phase, round, nightResults }) => {
      setGameState(prev => ({ ...prev, phase, round, nightResults }));
      if (nightResults && nightResults.deadPlayers) {
        if (nightResults.deadPlayers.length > 0) {
          nightResults.deadPlayers.forEach((p: any) => {
            setPlayers(prev => prev.map(pl => pl.id === p.id ? { ...pl, alive: false, role: p.role } : pl));
            setMessages(prev => [...prev, { from: 'СИСТЕМА', message: `Этой ночью погиб(ла) ${p.name}. Роль: ${p.role}`, type: 'system' }]);
          });
        } else {
          setMessages(prev => [...prev, { from: 'СИСТЕМА', message: `Этой ночью никто не погиб.`, type: 'system' }]);
        }
      }
    });

    socket.on('game:over', ({ winner, players }) => {
      setGameState(prev => ({ ...prev, phase: 'ИГРА_ОКОНЧЕНА', winner }));
      setPlayers(players);
    });

    socket.on('mafia:chatMessage', (msg) => {
      setMessages(prev => [...prev, { ...msg, type: 'mafia' }]);
    });

    socket.on('dead:chatMessage', (msg) => {
      setMessages(prev => [...prev, { ...msg, type: 'dead' }]);
    });

    socket.on('day:chatMessage', (msg) => {
      setMessages(prev => [...prev, { ...msg, type: 'day' }]);
    });

    socket.on('system:message', (message) => {
      setMessages(prev => [...prev, { from: 'СИСТЕМА', message: String(message), type: 'system' }]);
    });

    socket.on('private:message', ({ from, message }) => {
      setMessages(prev => [...prev, { from: `[ПРИВАТ] ${from}`, message: String(message), type: 'system' }]);
    });

    socket.on('mafia:voteUpdate', ({ votes }) => {
      setMafiaVotes(votes);
    });

    socket.on('voting:update', ({ votes }) => {
      setDayVotes(votes);
    });

    socket.on('commissioner:result', ({ targetName, result }) => {
      setMessages(prev => [...prev, { from: 'КОМИССАР', message: `Результат проверки: ${targetName} — ${result}`, type: 'system' }]);
    });

    socket.on('host:fullState', (state) => {
      setHostState(state);
      setPlayers(Array.from(Object.values(state.players)));
      setGameState(state.state);
    });

    socket.on('error', (msg) => {
      setError(msg);
      setTimeout(() => setError(null), 3000);
    });

    return () => {
      socket.off('room:created');
      socket.off('room:joined');
      socket.off('room:playerJoined');
      socket.off('room:playerLeft');
      socket.off('game:started');
      socket.off('game:roleAssigned');
      socket.off('game:phaseChanged');
      socket.off('game:over');
      socket.off('mafia:chatMessage');
      socket.off('dead:chatMessage');
      socket.off('day:chatMessage');
      socket.off('system:message');
      socket.off('mafia:voteUpdate');
      socket.off('voting:update');
      socket.off('host:fullState');
      socket.off('error');
    };
  }, []);

  const createRoom = () => {
    if (!name) return setError('Введите ваше имя');
    socket.emit('host:createRoom', { hostName: name });
  };

  const joinRoom = () => {
    if (!name || !roomId) return setError('Введите имя и код комнаты');
    socket.emit('player:joinRoom', { roomId, playerName: name });
    setMe({ id: socket.id!, name, alive: true, connected: true });
  };

  const startGame = () => {
    socket.emit('host:startGame', { roomId });
  };

  const setPhase = (phase: Phase) => {
    socket.emit('host:setPhase', { roomId, phase });
  };

  const sendNightResult = () => {
    socket.emit('host:confirmNightEnd', { roomId });
  };

  const castVote = (targetId: string | null) => {
    if (gameState.phase === 'ХОД_МАФИИ') {
      socket.emit('mafia:chooseTarget', { roomId, targetId });
    } else if (gameState.phase === 'ГОЛОСОВАНИЕ') {
      socket.emit('player:vote', { roomId, targetId });
    } else if (gameState.phase === 'ХОД_ДОКТОРА') {
      socket.emit('doctor:chooseTarget', { roomId, targetId });
    } else if (gameState.phase === 'ХОД_КОМИССАРА') {
      socket.emit('commissioner:chooseTarget', { roomId, targetId });
    }
  };

  const sendMessage = (text: string) => {
    socket.emit('player:chatMessage', { roomId, message: text });
  };

  // --- Views ---

  if (view === 'HOME') {
    return (
      <div className="min-h-screen bg-black text-zinc-100 flex items-center justify-center p-4 relative overflow-hidden">
        {/* Decorative background elements */}
        <div className="absolute top-1/4 -left-20 w-80 h-80 bg-indigo-600/10 rounded-full blur-[120px]" />
        <div className="absolute bottom-1/4 -right-20 w-80 h-80 bg-red-600/10 rounded-full blur-[120px]" />

        <motion.div 
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          className="max-w-md w-full relative z-10"
        >
          <div className="text-center mb-10">
            <h1 className="text-5xl font-black tracking-tighter mb-3 bg-gradient-to-b from-white to-zinc-500 bg-clip-text text-transparent">
              МАФИЯ ОНЛАЙН
            </h1>
            <p className="text-zinc-500 font-medium tracking-wide text-sm uppercase">Классическая дедуктивная игра</p>
          </div>
          
          <Card className="p-8 border-t-zinc-700/50">
            <div className="space-y-6">
              <div className="space-y-2">
                <label className="text-[10px] font-bold uppercase tracking-widest text-zinc-500 px-1">Ваше имя</label>
                <Input 
                  value={name} 
                  onChange={e => setName(e.target.value)} 
                  placeholder="Как вас зовут?" 
                  className="w-full"
                />
              </div>
              
              <div className="pt-2 flex flex-col gap-3">
                <Button onClick={createRoom} variant="primary" className="w-full py-4 text-base">Создать комнату</Button>
                <div className="flex items-center gap-4 py-2">
                  <div className="h-[1px] flex-1 bg-zinc-800" />
                  <span className="text-[10px] font-bold text-zinc-600 uppercase">ИЛИ ВОЙТИ</span>
                  <div className="h-[1px] flex-1 bg-zinc-800" />
                </div>
                <div className="flex gap-2">
                  <Input 
                    value={roomId} 
                    onChange={e => setRoomId(e.target.value.toUpperCase())} 
                    placeholder="КОД" 
                    className="flex-1 text-center font-mono tracking-widest uppercase"
                  />
                  <Button onClick={joinRoom} className="px-8">Войти</Button>
                </div>
              </div>
            </div>
          </Card>
          
          <AnimatePresence>
            {error && (
              <motion.div 
                initial={{ opacity: 0, scale: 0.95 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.95 }}
                className="mt-6 p-4 rounded-lg bg-red-500/10 border border-red-500/20 text-red-400 text-center text-sm font-medium"
              >
                {error}
              </motion.div>
            )}
          </AnimatePresence>
        </motion.div>
      </div>
    );
  }

  if (view === 'HOST') {
    return <HostView roomId={roomId} hostState={hostState} setPhase={setPhase} startGame={startGame} sendNightResult={sendNightResult} />;
  }

  if (view === 'LOBBY') {
    return (
      <div className="min-h-screen bg-[#0a0a0a] text-[#e0e0e0] p-8">
        <div className="max-w-2xl mx-auto space-y-8">
          <div className="flex justify-between items-end border-b border-zinc-800 pb-4">
            <div>
              <h1 className="text-3xl font-black uppercase tracking-widest">ЛОББИ</h1>
              <p className="text-zinc-500 font-medium">Ожидание начала игры ведущим...</p>
            </div>
            <div className="text-right">
              <p className="text-[10px] text-zinc-600 font-bold uppercase tracking-widest">Код комнаты</p>
              <p className="text-3xl font-black text-white tracking-widest">{roomId}</p>
            </div>
          </div>
          
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {players.map(p => (
              <Card key={p.id} className="flex justify-between items-center px-6 py-4 bg-zinc-900/40">
                <span className="font-bold">{p.name}</span>
                {!p.connected ? (
                  <span className="text-[10px] text-red-500 font-black uppercase border border-red-500/30 px-2 py-0.5 rounded">Отключен</span>
                ) : (
                  <span className="text-[10px] text-emerald-500 font-black uppercase border border-emerald-500/30 px-2 py-0.5 rounded">В сети</span>
                )}
              </Card>
            ))}
            {Array.from({ length: Math.max(0, 4 - players.length) }).map((_, i) => (
              <Card key={i} className="opacity-10 border-dashed flex justify-center items-center py-4">
                <span className="text-xs uppercase font-bold tracking-widest">Свободный слот</span>
              </Card>
            ))}
          </div>
        </div>
      </div>
    );
  }

  if (view === 'GAME') {
    return (
      <GameView 
        me={me!} 
        players={players} 
        gameState={gameState} 
        messages={messages} 
        mafiaVotes={mafiaVotes}
        dayVotes={dayVotes}
        castVote={castVote}
        sendMessage={sendMessage}
        roomId={roomId}
      />
    );
  }

  return null;
}

// --- View Components ---

function HostView({ roomId, hostState, setPhase, startGame, sendNightResult }: any) {
  if (!hostState) return (
    <div className="min-h-screen bg-black flex items-center justify-center">
      <div className="w-8 h-8 border-2 border-indigo-600 border-t-transparent rounded-full animate-spin" />
    </div>
  );

  const players = Array.from(Object.values(hostState.players)) as any[];
  const phase = hostState.state.phase;

  return (
    <div className="min-h-screen bg-[#020202] text-zinc-300 flex flex-col font-sans">
      {/* Top Bar */}
      <header className="h-20 border-b border-zinc-800/50 bg-black/40 backdrop-blur-md flex items-center justify-between px-8 shrink-0">
        <div className="flex items-center gap-6">
          <div className="h-10 w-[2px] bg-indigo-600" />
          <div>
            <h2 className="text-sm font-bold tracking-widest text-white uppercase">ПАНЕЛЬ ВЕДУЩЕГО</h2>
            <div className="flex items-center gap-3 mt-0.5">
              <span className="text-[10px] bg-zinc-800 px-2 py-0.5 rounded text-zinc-400 font-mono tracking-tighter uppercase">КОМНАТА: {roomId}</span>
              <span className="text-[10px] bg-indigo-950/40 px-2 py-0.5 rounded text-indigo-400 font-bold uppercase tracking-tighter">{phase}</span>
              <span className="text-[10px] text-zinc-600 uppercase font-bold">Раунд {hostState.state.round}</span>
            </div>
          </div>
        </div>
        <div className="flex items-center gap-3">
          {phase === 'ЛОББИ' && (
            <Button onClick={startGame} disabled={players.length < 4} variant="primary">Начать игру</Button>
          )}
          <Button variant="danger" onClick={() => window.location.reload()}>Выйти</Button>
        </div>
      </header>

      <main className="flex-1 flex overflow-hidden">
        {/* Left: Player Roster */}
        <aside className="w-80 border-r border-zinc-800/30 bg-black/20 overflow-y-auto">
          <div className="p-6">
            <h3 className="text-[10px] font-bold uppercase tracking-widest text-zinc-500 mb-6 flex justify-between items-center">
              СПИСОК ИГРОКОВ
              <span className="bg-zinc-800 px-1.5 py-0.5 rounded text-zinc-400">{players.length}</span>
            </h3>
            <div className="space-y-3">
              {players.map(p => (
                <div key={p.id} className={cn(
                  "group p-3 rounded-xl border transition-all",
                  p.alive ? "bg-zinc-900/40 border-zinc-800/50 hover:border-zinc-700/50" : "bg-black/40 border-zinc-900/50 opacity-40 grayscale"
                )}>
                  <div className="flex justify-between items-start mb-2">
                    <div>
                      <p className="text-sm font-bold text-zinc-100">{p.name}</p>
                      <p className="text-[10px] text-zinc-500 font-medium uppercase mt-0.5">{p.role || 'Раздача...'}</p>
                    </div>
                    <div className="flex flex-col items-end gap-1.5">
                      <div className={cn(
                        "text-[9px] px-2 py-0.5 rounded-full font-bold uppercase",
                        p.alive ? "bg-emerald-950/30 text-emerald-500" : "bg-red-950/30 text-red-500"
                      )}>
                        {p.alive ? 'Жив' : 'Мертв'}
                      </div>
                      {phase === 'ГОЛОСОВАНИЕ' && (
                        <span className="text-[9px] font-bold text-white bg-zinc-800 px-1.5 py-0.5 rounded uppercase">
                          {Object.values(hostState.state.dayVotes).filter(v => v === p.id).length} ГОЛОСОВ
                        </span>
                      )}
                    </div>
                  </div>
                  {p.alive && (
                    <div className="pt-2 border-t border-zinc-800/30 flex gap-1 mt-1 opacity-0 group-hover:opacity-100 transition-opacity">
                      <Button variant="danger" className="flex-1 py-1 text-[9px] rounded-md" onClick={() => socket.emit('host:executePlayer', { roomId, playerId: p.id })}>
                        УБИТЬ
                      </Button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        </aside>

        {/* Center: Command Center */}
        <div className="flex-1 p-8 overflow-y-auto bg-[radial-gradient(circle_at_center,_#111_0%,_#020202_100%)]">
          <div className="max-w-4xl mx-auto space-y-8">
            <section className="grid grid-cols-2 gap-6">
              <Card className="p-6 space-y-5 bg-zinc-900/40 border-zinc-800/40">
                <header className="flex items-center gap-3">
                  <div className="w-8 h-8 rounded-lg bg-indigo-600/10 flex items-center justify-center text-indigo-500">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" className="w-4 h-4"><path d="M12 3v1m0 16v1m9-9h-1M4 12H3m15.364-6.364l-.707.707M6.343 17.657l-.707.707m12.728 0l-.707-.707M6.343 6.343l-.707-.707" /></svg>
                  </div>
                  <h4 className="text-xs font-bold uppercase tracking-widest text-zinc-100">Ночные операции</h4>
                </header>
                <div className="grid gap-2">
                  <Button onClick={() => setPhase('НАЧАЛО_НОЧИ')} disabled={phase === 'НАЧАЛО_НОЧИ'} variant={phase === 'НАЧАЛО_НОЧИ' ? 'secondary' : 'primary'}>Начать ночь</Button>
                  <Button onClick={() => setPhase('ХОД_МАФИИ')} disabled={phase !== 'НАЧАЛО_НОЧИ' && phase !== 'ХОД_МАФИИ'}>Разбудить мафию</Button>
                  <Button onClick={() => setPhase('ХОД_ДОКТОРА')} disabled={phase !== 'ХОД_МАФИИ' && phase !== 'ХОД_ДОКТОРА'}>Разбудить доктора</Button>
                  <Button onClick={() => setPhase('ХОД_КОМИССАРА')} disabled={phase !== 'ХОД_ДОКТОРА' && phase !== 'ХОД_КОМИССАРА'}>Разбудить комиссара</Button>
                  <Button onClick={() => socket.emit('host:sendCommissionerResult', { roomId })} variant="secondary" className="border-amber-900/30 text-amber-500">Отправить результат проверки</Button>
                  <Button onClick={sendNightResult} variant="primary" className="bg-emerald-600 hover:bg-emerald-500 shadow-emerald-900/20 mt-2">Завершить ночь</Button>
                </div>
              </Card>

              <Card className="p-6 space-y-5 bg-zinc-900/40 border-zinc-800/40">
                <header className="flex items-center gap-3">
                  <div className="w-8 h-8 rounded-lg bg-amber-600/10 flex items-center justify-center text-amber-500">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" className="w-4 h-4"><circle cx="12" cy="12" r="5"/><path d="M12 1v2m0 18v2M4.22 4.22l1.42 1.42m12.72 12.72l1.42 1.42M1 12h2m18 0h2M4.22 19.78l1.42-1.42M18.36 5.64l1.42-1.42"/></svg>
                  </div>
                  <h4 className="text-xs font-bold uppercase tracking-widest text-zinc-100">Дневные операции</h4>
                </header>
                <div className="grid gap-2">
                  <Button onClick={() => setPhase('ОБСУЖДЕНИЕ')}>Начать обсуждение</Button>
                  <Button onClick={() => setPhase('ГОЛОСОВАНИЕ')}>Начать голосование</Button>
                  <Button onClick={() => setPhase('НАЧАЛО_НОЧИ')} variant="danger">Пропустить казнь</Button>
                </div>
              </Card>
            </section>

            <section className="space-y-4">
              <h4 className="text-[10px] font-bold uppercase tracking-widest text-zinc-500">Активность ролей</h4>
              <Card className="bg-black/40 border-zinc-800/30 p-6">
                <div className="space-y-4 font-mono text-xs">
                  {hostState.state.mafiaTarget ? (
                    <div className="flex items-center gap-3 text-red-400">
                      <div className="w-1.5 h-1.5 rounded-full bg-red-500 animate-pulse" />
                      <span>МАФИЯ ВЫБРАЛА: <strong className="text-white">{players.find(p => p.id === hostState.state.mafiaTarget)?.name}</strong></span>
                    </div>
                  ) : (
                    <div className="text-zinc-700 italic">Мафия еще не сделала выбор...</div>
                  )}
                  {hostState.state.doctorTarget && (
                    <div className="flex items-center gap-3 text-emerald-400">
                      <div className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                      <span>ДОКТОР ЛЕЧИТ: <strong className="text-white">{players.find(p => p.id === hostState.state.doctorTarget)?.name}</strong></span>
                    </div>
                  )}
                  {hostState.state.commissionerTarget && (
                    <div className="flex items-center gap-3 text-amber-400">
                      <div className="w-1.5 h-1.5 rounded-full bg-amber-500" />
                      <span>КОМИССАР ПРОВЕРЯЕТ: <strong className="text-white">{players.find(p => p.id === hostState.state.commissionerTarget)?.name}</strong></span>
                    </div>
                  )}
                </div>
              </Card>
            </section>
          </div>
        </div>
      </main>
    </div>
  );
}

function GameView({ me, players, gameState, messages, mafiaVotes, dayVotes, castVote, sendMessage, roomId }: any) {
  const [inputText, setInputText] = useState('');
  const isNight = gameState.phase.includes('НОЧ') || gameState.phase.includes('ХОД');
  const chatRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (chatRef.current) {
      chatRef.current.scrollTop = chatRef.current.scrollHeight;
    }
  }, [messages]);

  const handleSend = (e: React.FormEvent) => {
    e.preventDefault();
    if (!inputText.trim()) return;
    sendMessage(inputText);
    setInputText('');
  };

  const getInstructions = () => {
    if (gameState.phase === 'ХОД_МАФИИ') return me.team === 'МАФИЯ' ? "ОБСУДИТЕ С ПОДЕЛЬНИКАМИ ПЛАН. ВЫБЕРИТЕ ЖЕРТВУ." : "ГОРОД ЗАСЫПАЕТ. МАФИЯ ВЫХОДИТ НА ОХОТУ.";
    if (gameState.phase === 'ХОД_ДОКТОРА') return me.role === 'ДОКТОР' ? "ВЫБЕРИТЕ, КОГО ВЫ ХОТИТЕ СПАСТИ ЭТОЙ НОЧЬЮ." : "ДОКТОР СОВЕРШАЕТ ОБХОД...";
    if (gameState.phase === 'ХОД_КОМИССАРА') return me.role === 'КОМИССАР' ? "ВЫБЕРИТЕ ПОДОЗРЕВАЕМОГО ДЛЯ ПРОВЕРКИ." : "КОМИССАР ИЩЕТ УЛИКИ...";
    if (gameState.phase === 'ОБСУЖДЕНИЕ') return "СОЛНЦЕ ВСТАЕТ. ВРЕМЯ ОБСУДИТЬ СОБЫТИЯ НОЧИ.";
    if (gameState.phase === 'ГОЛОСОВАНИЕ') return "СДЕЛАЙТЕ СВОЙ ВЫБОР. СУДЬБА ГОРОДА В ВАШИХ РУКАХ.";
    return "ОЖИДАНИЕ СЛЕДУЮЩЕЙ ФАЗЫ...";
  };

  return (
    <div className={cn(
      "min-h-screen transition-all duration-1000 flex flex-col font-sans",
      isNight ? "bg-black" : "bg-zinc-950"
    )}>
      {/* Game Header */}
      <header className="h-20 border-b border-zinc-800/40 bg-zinc-950/50 backdrop-blur-md flex items-center justify-between px-6 shrink-0 z-20">
        <div className="flex items-center gap-5">
           <div className={cn(
             "w-2.5 h-2.5 rounded-full animate-pulse",
             isNight ? "bg-indigo-600 shadow-[0_0_10px_rgba(79,70,229,0.5)]" : "bg-amber-500 shadow-[0_0_10px_rgba(245,158,11,0.5)]"
           )} />
           <div>
            <h2 className="text-sm font-black uppercase tracking-widest text-white leading-none">
              {isNight ? 'НОЧЬ' : 'ДЕНЬ'}
            </h2>
            <div className="flex items-center gap-2 mt-1.5">
              <span className="text-[10px] text-zinc-500 font-bold uppercase tracking-tighter">Раунд {gameState.round}</span>
              <span className="text-[10px] text-zinc-700">•</span>
              <span className="text-[10px] text-zinc-500 font-mono tracking-tighter uppercase">{roomId}</span>
            </div>
           </div>
        </div>

        <div className="flex flex-col items-end">
           <span className="text-[10px] text-zinc-500 font-bold uppercase tracking-widest mb-1">Ваша роль</span>
           <div className={cn(
             "px-3 py-1 rounded-md text-xs font-black uppercase tracking-widest border",
             me.team === 'МАФИЯ' ? "bg-red-950/20 border-red-900/50 text-red-500" : "bg-indigo-950/20 border-indigo-900/50 text-indigo-400"
           )}>
             {me.role}
           </div>
        </div>
      </header>

      <div className="flex-1 flex flex-col md:flex-row overflow-hidden relative">
        {/* Main Interaction Area */}
        <div className="flex-1 flex flex-col overflow-hidden relative">
          <div className="p-8 pb-4">
            <h3 className="text-zinc-500 text-[10px] font-black uppercase tracking-[0.2em] mb-8">{getInstructions()}</h3>
            
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4">
              <AnimatePresence>
                {players.map((p: any) => {
                  const isTargetedByMe = (gameState.phase === 'ХОД_МАФИИ' && mafiaVotes[me.id] === p.id) ||
                                         (gameState.phase === 'ГОЛОСОВАНИЕ' && dayVotes[me.id] === p.id);
                  const isMafiaAlly = me.team === 'МАФИЯ' && p.role === 'МАФИЯ' && p.id !== me.id;

                  return (
                    <motion.div 
                      layout
                      initial={{ opacity: 0, scale: 0.9 }}
                      animate={{ opacity: 1, scale: 1 }}
                      key={p.id}
                      onClick={() => p.alive && p.id !== me.id && castVote(p.id)}
                      className={cn(
                        "group relative rounded-2xl border transition-all duration-300 p-5 cursor-pointer select-none overflow-hidden",
                        p.alive 
                          ? isTargetedByMe 
                            ? "bg-indigo-600/10 border-indigo-500 ring-1 ring-indigo-500/50" 
                            : "bg-zinc-900/40 border-zinc-800/50 hover:border-zinc-700 hover:bg-zinc-900/60"
                          : "bg-zinc-950/50 border-zinc-900/50 opacity-40 grayscale",
                        me.id === p.id && "bg-white/5 border-white/20"
                      )}
                    >
                      <div className="flex flex-col items-center gap-4 relative z-10">
                        <div className={cn(
                          "w-16 h-16 rounded-2xl border flex items-center justify-center transition-transform duration-300 group-hover:scale-105",
                          p.alive ? "bg-zinc-800 border-zinc-700/50" : "bg-black border-zinc-900"
                        )}>
                          {p.id === me.id ? (
                            <RoleIcon role={me.role} className="text-indigo-400 w-8 h-8" />
                          ) : isMafiaAlly ? (
                            <RoleIcon role="МАФИЯ" className="text-red-500 w-8 h-8" />
                          ) : !p.alive && p.role && p.role !== 'НЕИЗВЕСТНО' ? (
                            <RoleIcon role={p.role} className="opacity-40 w-8 h-8" />
                          ) : (
                            <div className="w-8 h-8 rounded-full border-2 border-zinc-700/50" />
                          )}
                        </div>
                        <div className="text-center">
                          <p className="text-sm font-bold text-zinc-100 mb-1">{p.name}</p>
                          {gameState.phase === 'ГОЛОСОВАНИЕ' && p.alive && (
                            <div className="flex items-center justify-center gap-1.5">
                              <span className="text-[10px] font-black text-zinc-500 uppercase">Голосов</span>
                              <span className="text-xs font-black text-indigo-400">{Object.values(dayVotes).filter(v => v === p.id).length}</span>
                            </div>
                          )}
                        </div>
                      </div>
                      
                      {isTargetedByMe && (
                        <div className="absolute top-2 right-2">
                           <div className="w-2 h-2 rounded-full bg-indigo-500 animate-ping" />
                        </div>
                      )}
                    </motion.div>
                  );
                })}
              </AnimatePresence>
            </div>
          </div>

          <div className="mt-auto p-8 pt-0 flex flex-col gap-4">
            {gameState.phase === 'ГОЛОСОВАНИЕ' && (
              <Button onClick={() => castVote(null)} variant="secondary" className="self-center px-12 py-3">Воздержаться от голосования</Button>
            )}
            
            {gameState.phase === 'ИГРА_ОКОНЧЕНА' && (
              <div className="fixed inset-0 z-50 bg-black/90 backdrop-blur-xl flex items-center justify-center p-6 text-center">
                <motion.div initial={{ opacity: 0, y: 30 }} animate={{ opacity: 1, y: 0 }}>
                  <h1 className="text-7xl font-black tracking-tighter text-white mb-4">ИГРА ЗАВЕРШЕНА</h1>
                  <h2 className={cn("text-3xl font-black uppercase tracking-[0.3em] mb-12", gameState.winner === 'МАФИЯ' ? "text-red-500" : "text-indigo-500")}>
                    Победа: {gameState.winner}
                  </h2>
                  <Button onClick={() => window.location.reload()} variant="primary" className="px-12 py-4">Новая партия</Button>
                </motion.div>
              </div>
            )}
          </div>
        </div>

        {/* Sidebar Chat System */}
        <aside className="w-full md:w-96 border-t md:border-t-0 md:border-l border-zinc-800/40 flex flex-col bg-zinc-950/50 backdrop-blur-xl z-10">
          <div className="h-14 border-b border-zinc-800/40 flex items-center px-6">
            <h3 className="text-[10px] font-black uppercase tracking-widest text-zinc-500">
               ТЕРМИНАЛ СВЯЗИ <span className="text-zinc-700 mx-2">//</span> {me.alive ? 'ШИФРОВКА' : 'ЭФИР МЕРТВЫХ'}
            </h3>
          </div>
          
          <div ref={chatRef} className="flex-1 overflow-y-auto p-6 space-y-4 scrollbar-hide">
            {messages.map((m: any, i: number) => (
              <motion.div 
                initial={{ opacity: 0, x: 10 }} 
                animate={{ opacity: 1, x: 0 }} 
                key={i} 
                className={cn(
                  "p-3 rounded-xl border max-w-[90%]",
                  m.type === 'mafia' ? "bg-red-950/10 border-red-900/30 ml-auto" : 
                  m.type === 'dead' ? "bg-zinc-800/30 border-zinc-700/30" : 
                  m.type === 'system' ? "bg-indigo-950/10 border-indigo-900/30 mx-auto w-full text-center italic" : 
                  "bg-zinc-900/40 border-zinc-800/40"
                )}
              >
                {m.type !== 'system' && <span className="text-[9px] font-black text-zinc-600 uppercase block mb-1">{m.from}</span>}
                <p className="text-xs text-zinc-300 leading-relaxed font-medium">{m.message}</p>
              </motion.div>
            ))}
          </div>

          <form onSubmit={handleSend} className="p-4 bg-zinc-900/20">
            <div className="relative">
              <Input 
                value={inputText} 
                onChange={e => setInputText(e.target.value)} 
                placeholder="Введите сообщение..." 
                className="w-full pr-12 bg-zinc-950/50 border-zinc-800/50 text-xs"
                autoComplete="off"
              />
              <button type="submit" className="absolute right-2 top-1/2 -translate-y-1/2 w-8 h-8 rounded-lg bg-zinc-800 flex items-center justify-center text-zinc-500 hover:text-white transition-colors">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" className="w-4 h-4"><path d="M22 2L11 13M22 2l-7 20-4-9-9-4 20-7z"/></svg>
              </button>
            </div>
          </form>
        </aside>
      </div>
    </div>
  );
}

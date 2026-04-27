export type Phase = 
  | 'ЛОББИ'
  | 'РАСПРЕДЕЛЕНИЕ_РОЛЕЙ'
  | 'НАЧАЛО_НОЧИ'
  | 'ХОД_МАФИИ'
  | 'ХОД_ДОКТОРА'
  | 'ХОД_КОМИССАРА'
  | 'ХОД_ЛЮБОВНИЦЫ'
  | 'ХОД_МАНЬЯКА'
  | 'ИТОГИ_НОЧИ'
  | 'РАССВЕТ'
  | 'ОБСУЖДЕНИЕ'
  | 'ГОЛОСОВАНИЕ'
  | 'КАЗНЬ'
  | 'ИГРА_ОКОНЧЕНА';

export type Role = 
  | 'МИРНЫЙ'
  | 'КОМИССАР'
  | 'ДОКТОР'
  | 'ЛЮБОВНИЦА'
  | 'МАФИЯ'
  | 'ДОН'
  | 'МАНЬЯК';

export type Team = 'ГОРОД' | 'МАФИЯ' | 'НЕЙТРАЛ';

export interface Player {
  id: string;
  name: string;
  role?: Role;
  team?: Team;
  alive: boolean;
  connected: boolean;
}

export interface GameState {
  phase: Phase;
  round: number;
  winner?: Team | Role;
  nightResults?: {
    deadPlayers: { id: string; name: string; role: string }[];
  };
}

import data from './map-data.json';
import type { MapTerritory } from './types';
import type { GameMap } from './engine';

export const TERRITORIES = data.territories as unknown as MapTerritory[];
export const MAP: GameMap = Object.fromEntries(TERRITORIES.map(t => [t.id, t]));

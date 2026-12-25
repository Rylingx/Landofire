import { groundHeight } from './City.js';

// The elevated highway was removed; vehicles simply ride on the ground.
export const deckAt = () => null;
export const rideHeight = (x, z) => groundHeight(x, z);

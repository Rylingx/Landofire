// Health, armour, money and the held item. Pure data and rules: the HUD only reads it.
export const MONEY_MAX = 99999999;                 // largest amount the HUD has room for
const whole = (v) => (Number.isFinite(v) ? Math.max(0, Math.round(v)) : 0);

export class PlayerStats {
  constructor({ bus = null, maxHealth = 100, maxArmor = 100 } = {}) {
    Object.assign(this, { bus, maxHealth, maxArmor });
    this.health = maxHealth; this.armor = 0; this.money = 0;
    this.weapon = 'fist';                          // id of an icon in src/ui/icons.js; empty hands are a fist
  }

  get dead() { return this.health <= 0; }

  // Armour soaks damage first. Returns what was actually taken.
  damage(amount) {
    let n = whole(amount);
    if (!n || this.dead) return 0;
    const soaked = Math.min(this.armor, n);
    this.armor -= soaked; n -= soaked;
    const lost = Math.min(this.health, n);
    this.health -= lost;
    this.bus?.emit('player:damage', { amount: soaked + lost });
    return soaked + lost;
  }

  heal(amount) { if (!this.dead) this.health = Math.min(this.maxHealth, this.health + whole(amount)); }
  addArmor(amount) { this.armor = Math.min(this.maxArmor, this.armor + whole(amount)); }
  revive() { this.health = this.maxHealth; this.armor = 0; }

  addMoney(amount) { this.money = Math.min(MONEY_MAX, this.money + whole(amount)); }
  // False (and nothing taken) if the player cannot afford it.
  spend(amount) {
    const n = whole(amount);
    if (n > this.money) return false;
    this.money -= n;
    return true;
  }
}

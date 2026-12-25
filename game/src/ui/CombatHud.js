// Stamina and the opponent's health, shown only while a fight is going on.
export class CombatHud {
  constructor({ root }) {
    this.el = document.createElement('div'); this.el.className = 'fight-hud';
    this.el.innerHTML = '<div class="fight-foe"><span>RƏQİB</span><div><i></i></div></div><div class="fight-stamina"><div><i></i></div></div>';
    root.appendChild(this.el);
    this.foe = this.el.querySelector('.fight-foe'); this.foeBar = this.foe.querySelector('i');
    this.stamina = this.el.querySelector('.fight-stamina i');
    this._last = '';
    this.note = document.createElement('div'); this.note.className = 'fight-note';
    root.appendChild(this.note);
  }
  say(text) { this.note.textContent = text; this.note.classList.remove('on'); void this.note.offsetWidth; this.note.classList.add('on'); }
  update(combat, driving) {
    const show = !!combat && !driving && (combat.readyLeft > 0 || !!combat.target);
    const foe = show && combat.target ? Math.max(0, Math.round(combat.target.hp ?? 100)) : -1;
    const st = show ? Math.round((combat.stamina / combat.cfg.stamina) * 100) : 0;
    const state = `${show}|${foe}|${st}`;
    if (state === this._last) return;
    this._last = state;
    this.el.style.display = show ? 'block' : 'none';
    this.foe.style.visibility = foe >= 0 ? 'visible' : 'hidden';
    this.foeBar.style.width = Math.max(0, foe) + '%';
    this.stamina.style.width = st + '%';
  }
}

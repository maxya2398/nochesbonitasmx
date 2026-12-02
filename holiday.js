(() => {
  const month = new Intl.DateTimeFormat('en', { month: '2-digit', timeZone: 'America/Mexico_City' }).format(new Date());
  if (month !== '12') return;
  document.documentElement.classList.add('holiday-season');
  const hero = document.querySelector('.hero');
  if (!hero) return;
  const snow = document.createElement('div');
  snow.className = 'holiday-snow';
  snow.setAttribute('aria-hidden', 'true');
  for (let i = 0; i < 38; i++) {
    const flake = document.createElement('i');
    flake.style.cssText = `--x:${(i * 37 + 7) % 100}%;--duration:${12 + i % 7}s;--delay:-${i * 2.3}s;--size:${3 + i % 4}px`;
    snow.append(flake);
  }
  document.body.append(snow);
  const note = document.createElement('div');
  note.className = 'holiday-note';
  const text = document.createElement('p');
  text.textContent = 'Un diciembre lleno de calma y noches bonitas.';
  note.append(text);
  hero.querySelector('.hero-copy').append(note);
})();

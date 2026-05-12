// ==================== PROFILS / AUTH ====================
let currentUser = null; // { initials, name, role: 'superadmin'|'admin' }

function loginAs(initials, name, role) {
  currentUser = { initials, name, role };
  sessionStorage.setItem('smfUser', JSON.stringify(currentUser));
  applyProfile();
  document.getElementById('loginScreen').style.display = 'none';
  document.getElementById('appWrapper').classList.remove('hidden');
  // Init app on first login
  if (!window._appInited) { window._appInited = true; initApp(); }
}

function logout() {
  currentUser = null;
  sessionStorage.removeItem('smfUser');
  closeNavDrawer();
  document.getElementById('appWrapper').classList.add('hidden');
  document.getElementById('loginScreen').style.display = '';
}

function applyProfile() {
  if (!currentUser) return;
  const isSuperAdmin = currentUser.role === 'superadmin';
  // Update user badge
  const btn = document.getElementById('sbUserBtn');
  if (btn) { btn.textContent = currentUser.initials; btn.title = currentUser.name + ' · ' + (isSuperAdmin ? 'Super Admin' : 'Admin'); }
  // Dashboard visibility
  document.querySelectorAll('.nav-dashboard-btn, .sb-dashboard-link').forEach(el => {
    el.style.display = isSuperAdmin ? '' : 'none';
  });
  // Footer user info
  const fu = document.getElementById('sbFooterUser');
  if (fu) fu.innerHTML = `<span style="font-size:10px;background:${isSuperAdmin?'#f5f3ff':'#ecfdf5'};color:${isSuperAdmin?'#7c3aed':'#059669'};border-radius:100px;padding:2px 8px;font-weight:700">${isSuperAdmin?'Super Admin':'Admin'}</span> ${currentUser.name}`;
}

function checkStoredSession() {
  const stored = sessionStorage.getItem('smfUser');
  if (stored) {
    try {
      currentUser = JSON.parse(stored);
      applyProfile();
      document.getElementById('loginScreen').style.display = 'none';
      document.getElementById('appWrapper').classList.remove('hidden');
      return true;
    } catch(e) {}
  }
  return false;
}

// ==================== STATE ====================
let currentDate  = new Date(2026, 4, 11); // 11 mai 2026
let currentView  = 'mois';
let miniCalDate  = new Date(currentDate);
let checkedCollabs = new Set();
let activeFilters  = { urgence: '', client: '', collab: '', ral: '', statut: '' };
let iaEventIds     = new Set();
let iaGenerated    = false;
let iaLastResults  = null;
// nextEvId is declared in data.js — do NOT redeclare here
let collabPanelOpen = false;
let iaPanelSBOpen   = false;

// ==================== JOURS FÉRIÉS FRANCE 2026-2028 ====================
const JOURS_FERIES = new Set([
  '2026-01-01','2026-04-06','2026-05-01','2026-05-08','2026-05-14',
  '2026-05-25','2026-07-14','2026-08-15','2026-11-01','2026-11-11','2026-12-25',
  '2027-01-01','2027-03-29','2027-05-01','2027-05-08','2027-05-06',
  '2027-05-17','2027-07-14','2027-08-15','2027-11-01','2027-11-11','2027-12-25',
  '2028-01-01','2028-04-17','2028-05-01','2028-05-08','2028-05-25',
  '2028-06-05','2028-07-14','2028-08-15','2028-11-01','2028-11-11','2028-12-25',
]);

function isWorkday(d) {
  const dow = d.getDay();
  if (dow === 0 || dow === 6) return false;
  return !JOURS_FERIES.has(dateToStr(d));
}
function advanceToWorkday(d) {
  while (!isWorkday(d)) d.setDate(d.getDate() + 1);
}
function buildWorkdayBlocks(days) {
  if (!days.length) return [];
  const blocks = []; let cur = [days[0]];
  for (let i = 1; i < days.length; i++) {
    const prev = days[i-1], next = days[i];
    const diff = (next - prev) / 86400000;
    if (diff <= 1 || (diff <= 3 && !isWorkday(new Date(+prev + 86400000)))) {
      cur.push(next);
    } else { blocks.push(cur); cur = [next]; }
  }
  blocks.push(cur);
  return blocks;
}

// ==================== INIT ====================
window.addEventListener('DOMContentLoaded', () => {
  initDarkMode();
  // If session stored, auto-login; else show login screen
  if (!checkStoredSession()) {
    document.getElementById('loginScreen').style.display = '';
    document.getElementById('appWrapper').classList.add('hidden');
  } else {
    initApp();
  }
});

function initApp() {
  COLLABORATEURS.forEach(c => checkedCollabs.add(c.id));
  initPlanningEvents();
  renderCollabList();
  populateClientFilter();
  populateCollabFilter();
  populateRALFilter();
  renderMiniCal();
  renderView();
  bindEvents();
  updateIABadge();
  initResponsive();
}

// Generate PLANNING_EVENTS from chantiers that already have planifie_le set
function initPlanningEvents() {
  PLANNING_EVENTS = [];
  CHANTIERS.forEach(c => {
    if (!c.planifie_le || !c.fin_production) return;
    const collab = COLLABORATEURS.find(x => x.nom === c.fabrique_par)
                || COLLABORATEURS.find(x => x.nom.split(' ')[0] === c.fabrique_par?.split(' ')[0]);
    if (!collab) return; // skip if no collab matched
    // Split into contiguous workday blocks
    const start = new Date(c.planifie_le);
    const end   = new Date(c.fin_production);
    const days  = [];
    let cur = new Date(start);
    while (cur <= end) {
      if (isWorkday(cur)) days.push(new Date(cur));
      cur.setDate(cur.getDate() + 1);
    }
    if (!days.length) days.push(new Date(start));
    const blocks = buildWorkdayBlocks(days);
    blocks.forEach(block => {
      PLANNING_EVENTS.push({
        id: 'ev' + nextEvId++,
        chantier_id: c.id,
        title: c.reference,
        client: c.client,
        collaborateur_id: collab.id,
        date_start: dateToStr(block[0]),
        date_end: dateToStr(block[block.length - 1]),
        heure_start: '07:00',
        heure_end: '15:30',
        color: collab.color,
        type: 'chantier'
      });
    });
  });
}

// ==================== BIND ====================
function bindEvents() {
  // View pills desktop
  document.querySelectorAll('.sb-vpill').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.sb-vpill').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      currentView = btn.dataset.view;
      document.querySelectorAll('.mob-vpill').forEach(b => {
        b.classList.toggle('active', b.dataset.view === currentView);
      });
      renderView();
    });
  });
  // View pills mobile
  document.querySelectorAll('.mob-vpill').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.mob-vpill').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      currentView = btn.dataset.view;
      document.querySelectorAll('.sb-vpill').forEach(b => {
        b.classList.toggle('active', b.dataset.view === currentView);
      });
      renderView();
    });
  });
  document.getElementById('miniPrev').onclick = () => { miniCalDate.setMonth(miniCalDate.getMonth()-1); renderMiniCal(); };
  document.getElementById('miniNext').onclick = () => { miniCalDate.setMonth(miniCalDate.getMonth()+1); renderMiniCal(); };

  // Nav collab items
  const navCollabItems = document.getElementById('navCollabItems');
  if (navCollabItems) {
    COLLABORATEURS.forEach(c => {
      const btn = document.createElement('button');
      btn.className = 'nav-item nav-collab-item';
      btn.innerHTML = `<span class="nav-collab-dot" style="background:${c.color}"></span>${c.nom}`;
      btn.onclick = () => { checkedCollabs = new Set([c.id]); syncCollabCheckboxes(); renderView(); closeNavDrawer(); };
      navCollabItems.appendChild(btn);
    });
  }
}

function applyMobileFilter() {
  activeFilters.urgence = document.getElementById('mobFilterUrgence')?.value || '';
  activeFilters.client  = document.getElementById('mobFilterClient')?.value  || '';
  activeFilters.collab  = document.getElementById('mobFilterCollab')?.value  || '';
  activeFilters.ral     = document.getElementById('mobFilterRAL')?.value     || '';
  syncDesktopFilters();
  applyFilters();
}
function syncDesktopFilters() {
  ['filterUrgence','filterClient','filterCollab','filterRAL'].forEach((id, i) => {
    const keys = ['urgence','client','collab','ral'];
    const el = document.getElementById(id);
    if (el) el.value = activeFilters[keys[i]] || '';
  });
}

function populateMobileClientFilter() {
  const clients = [...new Set(CHANTIERS.map(c => c.client).filter(Boolean))].sort();
  ['mobFilterClient'].forEach(id => {
    const sel = document.getElementById(id);
    if (!sel) return;
    const cur = sel.value;
    sel.innerHTML = '<option value="">Client</option>' + clients.map(c => `<option value="${c}">${c}</option>`).join('');
    sel.value = cur;
  });
}

function toggleMobileFilter() {
  const bar = document.getElementById('mobileFilterBar');
  bar.classList.toggle('hidden');
  if (!bar.classList.contains('hidden')) {
    populateMobileClientFilter();
    // Sync
    const collabSel = document.getElementById('mobFilterCollab');
    if (collabSel && collabSel.options.length <= 1) {
      COLLABORATEURS.forEach(c => { const o = document.createElement('option'); o.value = c.nom; o.textContent = c.nom; collabSel.appendChild(o); });
    }
  }
}

// ==================== NAVIGATION ====================
function navigate(dir) {
  if (currentView === 'jour')    currentDate.setDate(currentDate.getDate() + dir);
  else if (currentView === 'semaine') currentDate.setDate(currentDate.getDate() + dir*7);
  else if (currentView === 'mois')  currentDate.setMonth(currentDate.getMonth() + dir);
  else if (currentView === 'annee') currentDate.setFullYear(currentDate.getFullYear() + dir);
  renderView(); renderMiniCal();
}
function goToday() {
  currentDate = new Date();
  renderView(); renderMiniCal();
}

// ==================== COLLABS ====================
function renderCollabList() {
  const list = document.getElementById('collabList');
  if (!list) return;
  const allChecked = COLLABORATEURS.every(c => checkedCollabs.has(c.id));
  list.innerHTML = `
    <div class="sb-collab-selectall">
      <label class="sb-collab-selectall-label">
        <input type="checkbox" ${allChecked?'checked':''} onchange="toggleAllCollabs(this.checked)" style="cursor:pointer"/>
        Tous / Aucun
      </label>
    </div>` +
    COLLABORATEURS.map(c => `
    <label class="collab-check-row">
      <input type="checkbox" value="${c.id}" ${checkedCollabs.has(c.id)?'checked':''} onchange="toggleCollab(${c.id},this.checked)"/>
      <span class="collab-dot" style="background:${c.color}"></span>
      <span class="collab-name">${c.nom}</span>
      <span class="collab-skills-mini">${(c.skills||[]).map(s=>`<span class="skill-chip">${s}</span>`).join('')}</span>
    </label>`).join('');
}
function toggleCollabPanel() {
  const list = document.getElementById('collabList');
  const chev = document.getElementById('collabChevron');
  collabPanelOpen = !collabPanelOpen;
  list.classList.toggle('hidden', !collabPanelOpen);
  chev.style.transform = collabPanelOpen ? 'rotate(180deg)' : '';
}
function toggleAllCollabs(checked) {
  if (checked) COLLABORATEURS.forEach(c => checkedCollabs.add(c.id));
  else checkedCollabs.clear();
  syncCollabCheckboxes(); renderView();
}
function toggleCollab(id, checked) {
  if (checked) checkedCollabs.add(id); else checkedCollabs.delete(id);
  renderView();
}
function syncCollabCheckboxes() {
  document.querySelectorAll('#collabList input[type=checkbox]').forEach(cb => {
    cb.checked = checkedCollabs.has(parseInt(cb.value));
  });
}
function getFilteredEvents() {
  return PLANNING_EVENTS.filter(ev => {
    if (!checkedCollabs.has(ev.collaborateur_id)) return false;
    const c = CHANTIERS.find(x => x.id === ev.chantier_id);
    if (activeFilters.urgence && c?.urgence !== activeFilters.urgence) return false;
    if (activeFilters.client  && c?.client  !== activeFilters.client)  return false;
    if (activeFilters.collab) {
      const collab = COLLABORATEURS.find(x => x.id === ev.collaborateur_id);
      if (!collab || collab.nom !== activeFilters.collab) return false;
    }
    if (activeFilters.ral && c?.coloris_ral !== activeFilters.ral) return false;
    if (activeFilters.statut && c?.statut !== activeFilters.statut) return false;
    return true;
  });
}
function applyFilters() {
  activeFilters.urgence = document.getElementById('filterUrgence')?.value || '';
  activeFilters.client  = document.getElementById('filterClient')?.value  || '';
  activeFilters.collab  = document.getElementById('filterCollab')?.value  || '';
  activeFilters.ral     = document.getElementById('filterRAL')?.value     || '';
  activeFilters.statut  = document.getElementById('filterStatut')?.value  || '';
  renderView();
}
function populateClientFilter() {
  const clients = [...new Set(CHANTIERS.map(c => c.client).filter(Boolean))].sort();
  ['filterClient','mobFilterClient'].forEach(id => {
    const sel = document.getElementById(id);
    if (!sel) return;
    const cur = sel.value;
    sel.innerHTML = `<option value="">Clients</option>` + clients.map(c=>`<option value="${c}">${c}</option>`).join('');
    sel.value = cur;
  });
}
function populateCollabFilter() {
  ['filterCollab','mobFilterCollab'].forEach(id => {
    const sel = document.getElementById(id);
    if (!sel) return;
    sel.innerHTML = `<option value="">Collaborateur</option>` + COLLABORATEURS.map(c=>`<option value="${c.nom}">${c.nom}</option>`).join('');
  });
}
function populateRALFilter() {
  const rals = [...new Set(CHANTIERS.map(c=>c.coloris_ral).filter(r=>r&&r.trim()))].sort();
  ['filterRAL','mobFilterRAL'].forEach(id => {
    const sel = document.getElementById(id);
    if (!sel) return;
    sel.innerHTML = `<option value="">Coloris RAL</option>` + rals.map(r=>`<option value="${r}">${r}</option>`).join('');
  });
}

// ==================== MINI CAL ====================
function renderMiniCal() {
  const y = miniCalDate.getFullYear(), m = miniCalDate.getMonth();
  const todayDow = new Date().getDay(); // 0=Sun…6=Sat
  const todayDowMon = todayDow === 0 ? 6 : todayDow - 1; // Mon=0…Sun=6
  const isSameMonth = miniCalDate.getFullYear() === new Date().getFullYear() && miniCalDate.getMonth() === new Date().getMonth();

  document.getElementById('miniMonthLabel').textContent =
    ['Janvier','Février','Mars','Avril','Mai','Juin','Juillet','Août','Septembre','Octobre','Novembre','Décembre'][m] + ' ' + y;

  // Update day-name headers — highlight today's column
  const dayNamesEl = document.querySelector('.mini-day-names');
  if (dayNamesEl) {
    const spans = dayNamesEl.querySelectorAll('span');
    spans.forEach((s, i) => {
      s.classList.toggle('today-col', isSameMonth && i === todayDowMon);
    });
  }

  const first = new Date(y, m, 1);
  let dow = first.getDay(); dow = dow === 0 ? 6 : dow - 1;
  const daysInMonth = new Date(y, m+1, 0).getDate();
  let html = '';
  for (let i = 0; i < dow; i++) html += `<span class="mini-empty"></span>`;
  for (let d = 1; d <= daysInMonth; d++) {
    const ds = `${y}-${pad(m+1)}-${pad(d)}`;
    const dateObj  = new Date(y,m,d);
    const isToday  = isSameDay(dateObj, new Date());
    const isCur    = isSameDay(dateObj, currentDate);
    const isFerie  = JOURS_FERIES.has(ds);
    const isWkend  = dateObj.getDay()===0 || dateObj.getDay()===6;
    const dayCol   = dateObj.getDay()===0?6:dateObj.getDay()-1; // col index Mon=0
    const isTodayWeekday = isSameMonth && dayCol === todayDowMon && !isToday;
    const classes = [
      'mini-day',
      isToday         ? 'today'          : '',
      isCur&&!isToday ? 'selected'       : '',
      isFerie         ? 'mini-ferie'     : '',
      isWkend         ? 'mini-wkend'     : '',
      isTodayWeekday  ? 'today-weekday'  : '',
    ].filter(Boolean).join(' ');
    html += `<span class="${classes}" onclick="jumpToDate(${y},${m},${d})">${d}</span>`;
  }
  document.getElementById('miniDays').innerHTML = html;
}

function jumpToDate(y, m, d) {
  currentDate = new Date(y, m, d);
  if (currentView === 'annee') currentView = 'mois';
  document.querySelectorAll('.sb-vpill,.mob-vpill').forEach(b => b.classList.toggle('active', b.dataset.view === currentView));
  renderView(); renderMiniCal();
}

// ==================== RENDER DISPATCH ====================
function renderView() {
  setPeriodLabel(currentView);
  if (currentView === 'jour')    renderDay();
  else if (currentView === 'semaine') renderWeek();
  else if (currentView === 'mois')    renderMonth();
  else if (currentView === 'annee')   renderYear();
  updateIAQuickBtn();
}

// ==================== WEEK VIEW ====================
function renderWeek() {
  const monday = getMonday(currentDate);
  const days = [];
  for (let i = 0; i < 7; i++) {
    const d = new Date(monday);
    d.setDate(monday.getDate() + i);
    days.push(d);
  }
  const events = getFilteredEvents();
  const HOURS = range(6, 20);

  let cols = days.map((d, di) => {
    const ds = dateToStr(d);
    const isToday = isSameDay(d, new Date());
    const isFerie = JOURS_FERIES.has(ds);
    const isWkend = d.getDay()===0 || d.getDay()===6;
    const dayEvs = events.filter(ev => ev.date_start <= ds && ev.date_end >= ds);
    const cols2 = computeEventColumns(dayEvs);
    const evHtml = dayEvs.map(ev => renderEventBlock(ev, cols2[ev.id]?.col||0, cols2[ev.id]?.total||1)).join('');
    return `<div class="week-col${isToday?' week-today':''}${isFerie||isWkend?' week-off':''}">
      <div class="week-col-head">
        <span class="week-dow">${['Dim','Lun','Mar','Mer','Jeu','Ven','Sam'][d.getDay()]}</span>
        <span class="week-day-num${isToday?' week-today-num':''}" onclick="jumpToDay(${JSON.stringify(ds)})">${d.getDate()}</span>
        ${isFerie?`<span class="week-ferie-label">Férié</span>`:''}
      </div>
      <div class="week-col-body" ondragover="e=>e.preventDefault()" ondrop="onDrop(event,'${ds}')">
        ${HOURS.map(h=>`<div class="week-hour-cell" onclick="handleCellClick('${ds}',${h})" ondragover="event.preventDefault()" ondrop="onDrop(event,'${ds}',${h})"></div>`).join('')}
        ${evHtml}
      </div>
    </div>`;
  }).join('');

  document.getElementById('calArea').innerHTML = `
    <div class="week-grid">
      <div class="week-time-col">
        <div class="week-time-head"></div>
        ${HOURS.map(h=>`<div class="week-time-cell">${pad(h)}:00</div>`).join('')}
      </div>
      <div class="week-cols">${cols}</div>
    </div>`;
}

// ==================== DAY VIEW (vue classique empilée par heure) ====================
function renderDay() {
  const ds = dateToStr(currentDate);
  const isToday = isSameDay(currentDate, new Date());
  const isFerie = JOURS_FERIES.has(ds);
  const isWkend = currentDate.getDay()===0 || currentDate.getDay()===6;
  const events  = getFilteredEvents().filter(ev => ev.date_start <= ds && ev.date_end >= ds);
  const HOURS   = range(6, 20);
  const cols2   = computeEventColumns(events);

  const evHtml = events.length
    ? events.map(ev => renderEventBlock(ev, cols2[ev.id]?.col||0, cols2[ev.id]?.total||1)).join('')
    : `<div class="day-empty-msg">
        <p>Aucun événement ce jour.</p>
        <button class="btn-add-event" onclick="handleCellClick('${ds}',8)">+ Ajouter</button>
      </div>`;

  document.getElementById('calArea').innerHTML = `
    <div class="week-grid">
      <div class="week-time-col">
        <div class="week-time-head"></div>
        ${HOURS.map(h=>`<div class="week-time-cell">${pad(h)}:00</div>`).join('')}
      </div>
      <div class="week-cols">
        <div class="week-col day-single-col${isToday?' week-today':''}${isFerie||isWkend?' week-off':''}">
          <div class="week-col-head">
            <span class="week-dow">${['Dimanche','Lundi','Mardi','Mercredi','Jeudi','Vendredi','Samedi'][currentDate.getDay()]}</span>
            <span class="week-day-num${isToday?' week-today-num':''}">${currentDate.getDate()}</span>
            ${isFerie?`<span class="week-ferie-label">Férié</span>`:''}
          </div>
          <div class="week-col-body" ondragover="event.preventDefault()" ondrop="onDrop(event,'${ds}')">
            ${HOURS.map(h=>`<div class="week-hour-cell" onclick="handleCellClick('${ds}',${h})" ondragover="event.preventDefault()" ondrop="onDrop(event,'${ds}',${h})"></div>`).join('')}
            ${evHtml}
          </div>
        </div>
      </div>
    </div>`;
}

// ==================== MONTH VIEW ====================
function renderMonth() {
  const y = currentDate.getFullYear(), m = currentDate.getMonth();
  const firstDay = new Date(y, m, 1);
  let dow = firstDay.getDay(); dow = dow===0 ? 6 : dow-1;
  const daysInMonth = new Date(y, m+1, 0).getDate();
  const events = getFilteredEvents();

  const dayNames = ['Lun','Mar','Mer','Jeu','Ven','Sam','Dim'];

  let cells = '<div class="month-grid">';
  dayNames.forEach(dn => { cells += `<div class="month-head-cell">${dn}</div>`; });

  for (let i = 0; i < dow; i++) cells += `<div class="month-cell month-empty"></div>`;

  for (let d = 1; d <= daysInMonth; d++) {
    const date = new Date(y, m, d);
    const ds = dateToStr(date);
    const isToday = isSameDay(date, new Date());
    const isFerie = JOURS_FERIES.has(ds);
    const isWkend = date.getDay()===0 || date.getDay()===6;
    const dayEvs  = events.filter(ev => ev.date_start <= ds && ev.date_end >= ds);
    const MAX_SHOW = 3;
    const evHtml = dayEvs.slice(0, MAX_SHOW).map(ev => {
      const c = CHANTIERS.find(x => x.id === ev.chantier_id);
      const urg = c?.urgence==='urgent'?'🔴':c?.urgence==='haute'?'🟠':'';
      return `<div class="month-ev" style="background:${ev.color}22;border-left:3px solid ${ev.color}" onclick="event.stopPropagation();openEventDetail('${ev.id}')" draggable="true" ondragstart="onEventDragStart(event,'${ev.id}')">
        ${urg}<span>${ev.title.length>20?ev.title.slice(0,20)+'…':ev.title}</span>
      </div>`;
    }).join('');
    const more = dayEvs.length > MAX_SHOW ? `<div class="month-ev-more" onclick="event.stopPropagation();jumpToDay('${ds}')">+${dayEvs.length-MAX_SHOW} autre${dayEvs.length-MAX_SHOW>1?'s':''}</div>` : '';
    cells += `<div class="month-cell${isToday?' month-today':''}${isFerie?' month-ferie':''}${isWkend?' month-wkend':''}" onclick="handleCellClick('${ds}',8)">
      <div class="month-day-num${isToday?' month-today-num':''}">${d}${isFerie?`<span class="month-ferie-dot" title="Jour férié">·</span>`:''}</div>
      ${evHtml}${more}
    </div>`;
  }
  cells += '</div>';
  document.getElementById('calArea').innerHTML = cells;
}

// ==================== YEAR VIEW ====================
function renderYear() {
  const y = currentDate.getFullYear();
  const months = Array.from({length:12},(_,i)=>i);
  let html = '<div class="year-grid">';
  months.forEach(m => {
    const name = ['Janvier','Février','Mars','Avril','Mai','Juin','Juillet','Août','Septembre','Octobre','Novembre','Décembre'][m];
    const firstDay = new Date(y,m,1);
    let dow = firstDay.getDay(); dow = dow===0?6:dow-1;
    const dim = new Date(y,m+1,0).getDate();
    const events = getFilteredEvents();
    let mini = `<div class="year-month"><div class="year-month-title" onclick="jumpToMonth(${y},${m})">${name}</div>`;
    mini += `<div class="year-mini-grid">`;
    ['L','M','M','J','V','S','D'].forEach(d => mini+=`<div class="year-mini-head">${d}</div>`);
    for (let i=0;i<dow;i++) mini+=`<div class="year-mini-empty"></div>`;
    for (let d=1;d<=dim;d++) {
      const date = new Date(y,m,d);
      const ds = dateToStr(date);
      const isToday = isSameDay(date, new Date());
      const isFerie = JOURS_FERIES.has(ds);
      const isWkend = date.getDay()===0||date.getDay()===6;
      const hasEv = events.some(ev => ev.date_start<=ds && ev.date_end>=ds);
      mini+=`<div class="year-mini-day${isToday?' ymini-today':''}${isFerie||isWkend?' ymini-off':''}${hasEv?' ymini-has-ev':''}" onclick="jumpToDay('${ds}')">${d}</div>`;
    }
    mini += `</div></div>`;
    html += mini;
  });
  html += '</div>';
  document.getElementById('calArea').innerHTML = html;
}
function jumpToMonth(y, m) {
  currentDate = new Date(y, m, 1);
  currentView = 'mois';
  document.querySelectorAll('.sb-vpill,.mob-vpill').forEach(b => b.classList.toggle('active', b.dataset.view===currentView));
  renderView(); renderMiniCal();
}
function jumpToDay(ds) {
  currentDate = new Date(ds);
  currentView = 'jour';
  document.querySelectorAll('.sb-vpill,.mob-vpill').forEach(b => b.classList.toggle('active', b.dataset.view===currentView));
  renderView(); renderMiniCal();
}

// ==================== EVENT FILTERING ====================
function getEventsForDay(date) {
  const ds = dateToStr(date);
  return getFilteredEvents().filter(ev => ev.date_start <= ds && ev.date_end >= ds);
}

// ==================== COLUMN LAYOUT ====================
function computeEventColumns(evs) {
  const result = {};
  const groups = [];
  evs.forEach(ev => {
    let placed = false;
    for (const g of groups) {
      if (!g.some(e => timesOverlap(e, ev))) { g.push(ev); placed=true; break; }
    }
    if (!placed) groups.push([ev]);
  });
  groups.forEach((g, col) => g.forEach(ev => { result[ev.id] = { col, total: groups.length }; }));
  return result;
}
function timesOverlap(a, b) {
  return timeToMin(a.heure_end||'17:00') > timeToMin(b.heure_start||'07:00') &&
         timeToMin(b.heure_end||'17:00') > timeToMin(a.heure_start||'07:00');
}

// ==================== RENDER EVENT ====================
function renderEventBlock(ev, col, total) {
  const c = CHANTIERS.find(x => x.id === ev.chantier_id);
  const collab = COLLABORATEURS.find(x => x.id === ev.collaborateur_id);
  const START_H = 6;
  const CELL_H  = 40;
  const hs = timeToMin(ev.heure_start||'07:00');
  const he = timeToMin(ev.heure_end  ||'15:30');
  const top  = ((hs/60 - START_H) * CELL_H);
  const h    = Math.max(((he-hs)/60 * CELL_H), 22);
  const w    = `calc(${100/total}% - 4px)`;
  const left = `calc(${col/total*100}% + 2px)`;
  const urg  = c?.urgence==='urgent'?'🔴':c?.urgence==='haute'?'🟠':'';
  return `<div class="cal-event" style="top:${top}px;height:${h}px;width:${w};left:${left};background:${ev.color}22;border-left:3px solid ${ev.color}"
    onclick="event.stopPropagation();openEventDetail('${ev.id}')" draggable="true" ondragstart="onEventDragStart(event,'${ev.id}')">
    <div class="cal-event-title">${urg}${ev.title.length>24?ev.title.slice(0,24)+'…':ev.title}</div>
    ${collab?`<div class="cal-event-collab" style="color:${collab.color}">${collab.nom.split(' ')[0]}</div>`:''}
  </div>`;
}

function handleCellClick(dateStr, hour) { openCreateModal('chantier', dateStr, hour); }

// ==================== DRAG & DROP ====================
let _dragEvId = null;
function onEventDragStart(e, evId) {
  _dragEvId = evId;
  e.dataTransfer.effectAllowed = 'move';
}
function onDrop(e, dateStr, hour) {
  e.preventDefault();
  const evId = _dragEvId;
  if (!evId) return;
  const ev = PLANNING_EVENTS.find(x => x.id === evId);
  if (!ev) return;
  const startD = new Date(ev.date_start);
  const endD   = new Date(ev.date_end);
  const diff   = endD - startD;
  const newStart = new Date(dateStr);
  const newEnd   = new Date(newStart.getTime() + diff);
  ev.date_start = dateToStr(newStart);
  ev.date_end   = dateToStr(newEnd);
  if (hour !== undefined) { ev.heure_start = pad(hour)+':00'; ev.heure_end = pad(Math.min(hour+8,19))+':30'; }
  renderView();
  showToast('✓ Événement déplacé');
}

// ==================== SEARCH ====================
function openSearchPanel() {
  document.getElementById('searchOverlay').classList.add('open');
  setTimeout(() => document.getElementById('searchInput')?.focus(), 100);
}
function closeSearchPanel() {
  document.getElementById('searchOverlay').classList.remove('open');
}
function closeSearch(e) {
  if (e.target === document.getElementById('searchOverlay')) closeSearchPanel();
}

function doSearch() {
  const q = document.getElementById('searchInput').value.trim().toLowerCase();
  const container = document.getElementById('searchResults');
  if (!q) { container.innerHTML = ''; return; }
  
  const results = CHANTIERS.filter(c => {
    if (!c.id && !c.reference && !c.date_commande) return false;
    // Search by: dossier number, reference, order date
    if (String(c.id).toLowerCase().includes(q)) return true;
    if ((c.reference||'').toLowerCase().includes(q)) return true;
    if ((c.date_commande||'').toLowerCase().includes(q)) return true;
    return false;
  }).slice(0, 20);

  if (!results.length) {
    container.innerHTML = `<div class="search-empty">Aucun résultat pour "${q}"</div>`;
    return;
  }
  container.innerHTML = results.map(c => {
    const urgIcon = c.urgence==='urgent'?'🔴':c.urgence==='haute'?'🟠':'🟢';
    const statDef = STATUTS_DEF[c.statut];
    const ev = PLANNING_EVENTS.find(e => e.chantier_id === c.id);
    return `<div class="search-result-row" onclick="openChantierDetailFromSearch(${c.id});closeSearchPanel()">
      <div class="search-result-left">
        <span class="search-result-id">#${c.id}</span>
        <span class="search-urg-icon">${urgIcon}</span>
      </div>
      <div class="search-result-center">
        <div class="search-result-ref">${c.reference||'—'}</div>
        <div class="search-result-meta">${c.client||''} · Cde: ${c.date_commande||'—'}</div>
      </div>
      <div class="search-result-right">
        <span class="search-result-statut" style="background:${statDef?.bg||'#f3f4f6'};color:${statDef?.color||'#6b7280'}">${c.statut}</span>
      </div>
    </div>`;
  }).join('');
}

function openChantierDetailFromSearch(id) {
  const c = CHANTIERS.find(x => x.id === id);
  if (!c) return;
  const ev = PLANNING_EVENTS.find(e => e.chantier_id === id);
  openChantierDetail(id, ev?.id || null);
}

// ==================== MODALS ====================
function openCreateModal(type, dateStr, hour) {
  document.getElementById('modalTitle').textContent = type==='chantier'?'📋 Nouveau dossier':'🔒 Nouvelle réservation';
  document.getElementById('modalBody').innerHTML = type==='chantier'
    ? buildChantierForm(dateStr, hour)
    : buildReservationForm(dateStr, hour);
  document.getElementById('modalOverlay').classList.add('open');
  document.getElementById('modal').classList.add('open');
}
function closeModal() {
  document.getElementById('modalOverlay').classList.remove('open');
  document.getElementById('modal').classList.remove('open');
}
function closeDetailModal() {
  document.getElementById('detailOverlay').classList.remove('open');
  document.getElementById('detailModal').classList.remove('open');
}

// -------------------- CREATE CHANTIER --------------------
function buildChantierForm(dateStr, hour) {
  const collabOpts = COLLABORATEURS.map(c => `<option value="${c.id}">${c.nom}</option>`).join('');
  const ouvragOpts = Object.keys(TEMPS_FABRICATION).map(k => `<option value="${k}">${k}</option>`).join('');
  const d  = dateStr || '';
  const hs = hour ? pad(hour)+':00' : '07:00';
  const he = hour ? pad(Math.min(hour+8, 18))+':30' : '15:30';
  return `
  <div class="form-grid form-compact">
    <div class="form-group full-width">
      <label>Référence *</label>
      <input type="text" id="f_reference" placeholder="Ex: SERR-AF 26/05001 LIDL LENS"/>
    </div>
    <div class="form-group">
      <label>Client</label>
      <select id="f_client"><option value="">— Sélectionner —</option>${CLIENTS.map(c=>`<option>${c}</option>`).join('')}</select>
    </div>
    <div class="form-group">
      <label>Urgence</label>
      <select id="f_urgence">
        <option value="normale">🟢 Normale</option>
        <option value="haute">🟠 Haute</option>
        <option value="urgent">🔴 Urgent</option>
      </select>
    </div>
    <div class="form-group">
      <label>Type d'ouvrage</label>
      <select id="f_ouvrage" onchange="onOuvrageChange()"><option value="">— Sélectionner —</option>${ouvragOpts}</select>
    </div>
    <div class="form-group">
      <label>Temps fab. (h)</label>
      <input type="number" id="f_temps" placeholder="Auto" oninput="autoCalcEnd()"/>
    </div>
    <div class="form-group">
      <label>Collaborateur</label>
      <select id="f_collab" onchange="onCollabChangeCreate()"><option value="">— Automatique IA —</option>${collabOpts}</select>
    </div>
    <div class="form-group">
      <label>Début planification</label>
      <input type="date" id="f_date_start" value="${d}" onchange="autoCalcEnd()"/>
    </div>
    <div class="form-group">
      <label>Fin planification</label>
      <input type="date" id="f_date_end" value="${d}"/>
    </div>
    <div class="form-group">
      <label>Heure début</label>
      <input type="time" id="f_heure_start" value="${hs}" step="900"/>
    </div>
    <div class="form-group">
      <label>Heure fin</label>
      <input type="time" id="f_heure_end" value="${he}" step="900"/>
    </div>
    <div class="form-group">
      <label>Date de livraison</label>
      <input type="date" id="f_date_livraison"/>
    </div>
    <div class="form-group">
      <label>Coloris RAL</label>
      <input type="text" id="f_ral" placeholder="Ex: RAL 7016"/>
    </div>
    <div class="form-group">
      <label>Traitement</label>
      <select id="f_traitement"><option value="Aucun">Aucun</option>${TRAITEMENTS.filter(t=>t!=='Aucun').map(t=>`<option>${t}</option>`).join('')}</select>
    </div>
    <div class="form-group">
      <label>Commentaire</label>
      <input type="text" id="f_commentaire" placeholder="Remarques…"/>
    </div>
    <div class="ia-compat-box" id="iaCompatBox" style="display:none"><span id="iaCompatMsg"></span></div>
  </div>
  <input type="hidden" id="f_date_commande" value="${d||dateToStr(new Date())}"/>
  <div class="form-actions-row">
    <button class="form-btn form-btn-cancel" onclick="closeModal()">✕ Annuler</button>
    <div class="form-btn-group">
      <button class="form-btn form-btn-create" onclick="saveChantier('create')">✓ Créer &amp; Planifier</button>
      <button class="form-btn form-btn-reserve" onclick="saveChantier('reserve')">📅 Réserver</button>
      <button class="form-btn form-btn-queue" onclick="saveChantier('queue')">⚡ File IA</button>
    </div>
  </div>`;
}

function switchFormTab(tab, btn) {
  document.querySelectorAll('.form-tab').forEach(b => b.classList.remove('active'));
  btn.classList.add('active');
  const collabGrp = document.getElementById('collabGroup');
  const dateStartGrp = document.getElementById('f_date_start')?.closest('.form-group');
  const dateEndGrp = document.getElementById('f_date_end')?.closest('.form-group');
  const btnGroup = document.getElementById('formBtnGroup');
  if (tab === 'planifier') {
    if (collabGrp) collabGrp.style.display = '';
    if (dateStartGrp) dateStartGrp.style.display = '';
    if (dateEndGrp) dateEndGrp.style.display = '';
    if (btnGroup) btnGroup.innerHTML = `
      <button class="form-btn form-btn-create" onclick="saveChantier('create')">✓ Créer &amp; Planifier</button>
    `;
  } else if (tab === 'reserver') {
    if (collabGrp) collabGrp.style.display = '';
    if (dateStartGrp) dateStartGrp.style.display = '';
    if (dateEndGrp) dateEndGrp.style.display = '';
    if (btnGroup) btnGroup.innerHTML = `
      <button class="form-btn form-btn-reserve" onclick="saveChantier('reserve')">📅 Réserver une date</button>
    `;
  } else if (tab === 'file') {
    if (collabGrp) collabGrp.style.display = 'none';
    if (dateStartGrp) dateStartGrp.style.display = 'none';
    if (dateEndGrp) dateEndGrp.style.display = 'none';
    if (btnGroup) btnGroup.innerHTML = `
      <button class="form-btn form-btn-queue" onclick="saveChantier('queue')">⚡ Ajouter à la file IA</button>
    `;
  }
}

function onOuvrageChange() {
  const ouvrage = document.getElementById('f_ouvrage').value;
  const tf = TEMPS_FABRICATION[ouvrage];
  if (tf) { document.getElementById('f_temps').value = tf.heures; autoCalcEnd(); checkCollabCompat(); }
}
function onCollabChangeCreate() { checkCollabCompat(); }
function checkCollabCompat() {
  const collabId = parseInt(document.getElementById('f_collab').value);
  const ouvrage  = document.getElementById('f_ouvrage').value;
  const box = document.getElementById('iaCompatBox');
  if (!collabId || !ouvrage) { if(box) box.style.display='none'; return; }
  const collab = COLLABORATEURS.find(c => c.id === collabId);
  const tf = TEMPS_FABRICATION[ouvrage];
  if (!collab || !tf) { if(box) box.style.display='none'; return; }
  const ok = tf.skills.some(s => collab.skills.includes(s));
  if(box) {
    box.style.display = 'block';
    box.className = 'ia-compat-box ' + (ok?'compat-ok':'compat-warn');
    document.getElementById('iaCompatMsg').textContent = ok
      ? `✓ ${collab.nom} est compétent pour cet ouvrage`
      : `⚠ ${collab.nom} n'a pas les compétences requises (${tf.skills.join(', ')})`;
  }
}
function autoCalcEnd() {
  const ds = document.getElementById('f_date_start')?.value;
  const t  = parseFloat(document.getElementById('f_temps')?.value) || 0;
  if (!ds || !t) return;
  let d = new Date(ds), remainH = t;
  advanceToWorkday(d);
  while (remainH > 0) {
    const dow  = d.getDay();
    const dayH = dow===5 ? 7.3 : 7.8;
    remainH -= Math.min(remainH, dayH);
    if (remainH > 0) { d.setDate(d.getDate()+1); advanceToWorkday(d); }
  }
  const endEl = document.getElementById('f_date_end');
  if (endEl) endEl.value = dateToStr(d);
}

function saveChantier(mode='create') {
  const ref = document.getElementById('f_reference').value.trim();
  if (!ref) { showToast('⚠ La référence est obligatoire', true); return; }
  const newId    = Math.max(...CHANTIERS.map(c => c.id), 0) + 1;
  const collabId = parseInt(document.getElementById('f_collab').value) || null;
  const collab   = COLLABORATEURS.find(c => c.id === collabId);
  const ds = document.getElementById('f_date_start')?.value || '';
  const de = document.getElementById('f_date_end')?.value || '';
  const hs = document.getElementById('f_heure_start')?.value || '07:00';
  const he = document.getElementById('f_heure_end')?.value   || '15:30';
  const addToQueue    = mode === 'queue';
  const isReservation = mode === 'reserve';

  // ── CONFLICT CHECK ── same collab + overlapping dates ──
  if (collabId && ds && (mode === 'create' || mode === 'reserve')) {
    const startNew = ds, endNew = de || ds;
    const conflicts = PLANNING_EVENTS.filter(ev => {
      if (ev.collaborateur_id !== collabId) return false;
      // date overlap
      return ev.date_start <= endNew && ev.date_end >= startNew;
    });
    if (conflicts.length > 0) {
      const conflict = conflicts[0];
      const conflictChan = CHANTIERS.find(c => c.id === conflict.chantier_id);
      const conflictType = conflict.type === 'reservation' ? 'réservation' : 'dossier planifié';
      const colNom = collab?.nom || 'Ce collaborateur';
      showConflictModal({
        newRef: ref, collabNom: colNom, ds, de: de||ds, hs, he,
        conflictRef: conflictChan?.reference || conflict.title,
        conflictEvId: conflict.id,
        conflictChId: conflict.chantier_id,
        conflictType,
        newId, mode,
        formSnapshot: {
          urgence: document.getElementById('f_urgence')?.value || 'normale',
          client: document.getElementById('f_client')?.value || '',
          commentaire: document.getElementById('f_commentaire')?.value || '',
          ral: document.getElementById('f_ral')?.value || '',
          traitement: document.getElementById('f_traitement')?.value || 'Aucun',
          temps: document.getElementById('f_temps')?.value || '',
          ouvrage: document.getElementById('f_ouvrage')?.value || '',
          date_livraison: document.getElementById('f_date_livraison')?.value || '',
          date_commande: document.getElementById('f_date_commande')?.value || dateToStr(new Date()),
          collabId, collab
        }
      });
      return; // stop — user must resolve conflict
    }
  }

  CHANTIERS.push({
    id: newId, reference: ref,
    urgence: document.getElementById('f_urgence')?.value || 'normale',
    client: document.getElementById('f_client')?.value || '',
    date_commande: document.getElementById('f_date_commande')?.value || dateToStr(new Date()),
    commentaire: document.getElementById('f_commentaire')?.value || '',
    coloris_ral: document.getElementById('f_ral')?.value || '',
    traitement: document.getElementById('f_traitement')?.value || 'Aucun',
    statut: isReservation ? 'Planifié' : (ds && collabId ? 'Planifié' : "A l'étude"),
    charge_affaire: 'Aucun', fabrique_par: collab ? collab.nom : 'Aucun',
    collaborateur_id_prefere: collabId || null,
    cout_matiere:'', cout_traitement:'', cout_logistique:'',
    temps_fabrication: document.getElementById('f_temps')?.value || '',
    nb_colis:'', type_erreur:'Aucune',
    descriptif: document.getElementById('f_ouvrage')?.value || '',
    date_livraison: document.getElementById('f_date_livraison')?.value || '',
    planifie_le: ds, fin_production: de,
    en_attente_planning: addToQueue,
    est_reservation: isReservation
  });

  const evClient = document.getElementById('f_client')?.value || '';
  const evColor  = collab ? collab.color : '#6366f1';

  if (isReservation) {
    const startDate = ds ? new Date(ds) : new Date(currentDate);
    const endDate   = de ? new Date(de) : new Date(startDate);
    PLANNING_EVENTS.push({ id:'ev'+nextEvId++, chantier_id:newId, title:ref,
      client:evClient, collaborateur_id:collabId,
      date_start:dateToStr(startDate), date_end:dateToStr(endDate),
      heure_start:hs||'07:00', heure_end:he||'15:30',
      color:evColor, type:'reservation' });
    if (collabId && !checkedCollabs.has(collabId)) { checkedCollabs.add(collabId); syncCollabCheckboxes(); }
  } else if (ds && collabId) {
    const startDate = new Date(ds);
    const endDate   = new Date(de||ds);
    const workedDays = [];
    let cur = new Date(startDate);
    advanceToWorkday(cur);
    while (cur <= endDate) {
      if (isWorkday(cur)) workedDays.push(new Date(cur));
      cur = new Date(cur); cur.setDate(cur.getDate()+1);
    }
    if (!workedDays.length) { const safe=new Date(startDate); advanceToWorkday(safe); workedDays.push(safe); }
    buildWorkdayBlocks(workedDays).forEach(block => {
      PLANNING_EVENTS.push({ id:'ev'+nextEvId++, chantier_id:newId, title:ref,
        client:evClient, collaborateur_id:collabId,
        date_start:dateToStr(block[0]), date_end:dateToStr(block[block.length-1]),
        heure_start:hs, heure_end:he, color:evColor, type:'chantier' });
    });
    if (!checkedCollabs.has(collabId)) { checkedCollabs.add(collabId); syncCollabCheckboxes(); }
  }

  closeModal(); renderView();
  updateIABadge(); renderSBQueueList();
  populateClientFilter(); populateRALFilter();
  const msgs = { create:`✓ Dossier #${newId} créé`, queue:`✓ Dossier #${newId} ajouté à la file IA`, reserve:`✓ Dossier #${newId} réservé` };
  showToast(msgs[mode]||msgs.create);
}

// ── CONFLICT MODAL ──
let _conflictCtx = null;
function showConflictModal(ctx) {
  _conflictCtx = ctx;
  const { newRef, collabNom, ds, de, conflictRef, conflictType } = ctx;
  const html = `
    <div class="conflict-box">
      <div class="conflict-icon">⚠️</div>
      <div class="conflict-title">Conflit de planning détecté</div>
      <div class="conflict-desc">
        <strong>${collabNom}</strong> est déjà assigné à un ${conflictType} sur cette période :<br>
        <span class="conflict-ref">« ${conflictRef} »</span>
      </div>
      <div class="conflict-period">Période demandée : ${ds}${de && de!==ds ? ' → '+de : ''}</div>
      <div class="conflict-actions">
        <button class="conflict-btn conflict-btn-cancel" onclick="closeModal()">✕ Annuler</button>
        <button class="conflict-btn conflict-btn-queue" onclick="resolveConflict('queue')">
          ⚡ Mettre en file IA<br><small>Sans collaborateur ni date</small>
        </button>
        <button class="conflict-btn conflict-btn-replace" onclick="resolveConflict('replace')">
          🔄 Remplacer l'existant<br><small>Supprimer l'ancien et planifier</small>
        </button>
        <button class="conflict-btn conflict-btn-keep" onclick="resolveConflict('keep')">
          📋 Créer sans collaborateur<br><small>À assigner manuellement</small>
        </button>
      </div>
    </div>`;
  document.getElementById('modalTitle').textContent = '⚠️ Conflit de planning';
  document.getElementById('modalBody').innerHTML = html;
  document.getElementById('modalOverlay').classList.add('open');
  document.getElementById('modal').classList.add('open');
}

function resolveConflict(resolution) {
  const ctx = _conflictCtx; if (!ctx) return;
  const { newId, newRef, conflictEvId, conflictChId, ds, de, hs, he, formSnapshot } = ctx;
  const { urgence, client, commentaire, ral, traitement, temps, ouvrage, date_livraison, date_commande, collabId, collab } = formSnapshot;
  const evColor = collab ? collab.color : '#6366f1';

  if (resolution === 'replace') {
    // Remove old event
    const idx = PLANNING_EVENTS.findIndex(e => e.id === conflictEvId);
    if (idx >= 0) PLANNING_EVENTS.splice(idx, 1);
    // Remove old chantier if it was newly created (in current session)
    // Don't remove real data
  }

  const finalCollabId = (resolution === 'queue' || resolution === 'keep') ? null : collabId;
  const finalCollab   = finalCollabId ? collab : null;
  const addToQueue    = resolution === 'queue';
  const isReservation = false;

  CHANTIERS.push({
    id: newId, reference: newRef,
    urgence, client, date_commande, commentaire,
    coloris_ral: ral, traitement,
    statut: (ds && finalCollabId && resolution==='replace') ? 'Planifié' : "A l'étude",
    charge_affaire: 'Aucun', fabrique_par: finalCollab ? finalCollab.nom : 'Aucun',
    collaborateur_id_prefere: finalCollabId,
    cout_matiere:'', cout_traitement:'', cout_logistique:'',
    temps_fabrication: temps, nb_colis:'', type_erreur:'Aucune',
    descriptif: ouvrage, date_livraison,
    planifie_le: (resolution==='replace')?ds:'', fin_production: (resolution==='replace')?de:'',
    en_attente_planning: addToQueue,
    est_reservation: false
  });

  if (resolution === 'replace' && ds && finalCollabId) {
    const startDate = new Date(ds), endDate = new Date(de||ds);
    const days = [];
    let cur = new Date(startDate); advanceToWorkday(cur);
    while (cur <= endDate) { if (isWorkday(cur)) days.push(new Date(cur)); cur=new Date(cur); cur.setDate(cur.getDate()+1); }
    if (!days.length) { const safe=new Date(startDate); advanceToWorkday(safe); days.push(safe); }
    buildWorkdayBlocks(days).forEach(block => {
      PLANNING_EVENTS.push({ id:'ev'+nextEvId++, chantier_id:newId, title:newRef,
        client, collaborateur_id:finalCollabId,
        date_start:dateToStr(block[0]), date_end:dateToStr(block[block.length-1]),
        heure_start:hs, heure_end:he, color:evColor, type:'chantier' });
    });
  }

  _conflictCtx = null;
  closeModal(); renderView();
  updateIABadge(); renderSBQueueList();
  const msgs = { queue:'⚡ Dossier mis en file IA', replace:'✓ Planning mis à jour', keep:'📋 Dossier créé sans collaborateur' };
  showToast(msgs[resolution] || '✓ Dossier créé');
}

// -------------------- CREATE RÉSERVATION --------------------
function buildReservationForm(dateStr, hour) {
  const collabOpts = COLLABORATEURS.map(c => `<option value="${c.id}">${c.nom}</option>`).join('');
  const d  = dateStr || '';
  const hs = hour ? pad(hour)+':00' : '07:00';
  return `
  <div class="form-grid">
    <div class="form-group full-width"><label>Titre *</label><input type="text" id="f_title" placeholder="Ex: RÉSERVATION – Visite client"/></div>
    <div class="form-group"><label>Client</label><select id="f_client"><option value="">— Sélectionner —</option>${CLIENTS.map(c=>`<option>${c}</option>`).join('')}</select></div>
    <div class="form-group"><label>Collaborateur assigné</label><select id="f_collab"><option value="">— Sélectionner —</option>${collabOpts}</select></div>
    <div class="form-group"><label>Date début *</label><input type="date" id="f_date_start" value="${d}"/></div>
    <div class="form-group"><label>Date fin</label><input type="date" id="f_date_end" value="${d}"/></div>
    <div class="form-group"><label>Heure début</label><input type="time" id="f_heure_start" value="${hs}"/></div>
    <div class="form-group"><label>Heure fin</label><input type="time" id="f_heure_end" value="17:00"/></div>
    <div class="form-group full-width"><label>Commentaire</label><textarea id="f_commentaire" rows="2" placeholder="Motif de la réservation…"></textarea></div>
  </div>
  <div class="form-actions">
    <button class="btn-secondary" onclick="closeModal()">Annuler</button>
    <button class="form-btn form-btn-reserve" onclick="saveReservation()">Créer la réservation</button>
  </div>`;
}
function saveReservation() {
  const title = document.getElementById('f_title').value.trim();
  if (!title) { showToast('⚠ Le titre est obligatoire', true); return; }
  const collabId = parseInt(document.getElementById('f_collab').value) || null;
  const collab   = COLLABORATEURS.find(c => c.id === collabId);
  PLANNING_EVENTS.push({ id:'ev'+nextEvId++, chantier_id:null, title,
    client: document.getElementById('f_client').value,
    collaborateur_id: collabId,
    date_start:  document.getElementById('f_date_start').value,
    date_end:    document.getElementById('f_date_end').value || document.getElementById('f_date_start').value,
    heure_start: document.getElementById('f_heure_start').value,
    heure_end:   document.getElementById('f_heure_end').value,
    color: collab ? collab.color : '#6366f1', type:'reservation' });
  if (collabId && !checkedCollabs.has(collabId)) { checkedCollabs.add(collabId); syncCollabCheckboxes(); }
  closeModal(); renderView();
  showToast('✓ Réservation créée');
}

// ==================== DETAIL MODALS ====================
function openEventDetail(evId) {
  const ev = PLANNING_EVENTS.find(e => e.id === evId);
  if (!ev) return;
  if (ev.type==='chantier' && ev.chantier_id) openChantierDetail(ev.chantier_id, evId);
  else openReservationDetail(ev);
}
function openChantierDetail(id, evId) {
  const c = CHANTIERS.find(x => x.id === id); if (!c) return;
  document.getElementById('detailTitle').textContent = `📋 Dossier #${c.id}`;
  document.getElementById('detailBody').innerHTML = buildChantierDetail(c, evId);
  document.getElementById('detailOverlay').classList.add('open');
  document.getElementById('detailModal').classList.add('open');
}
function buildChantierDetail(c, evId) {
  const statDef  = STATUTS_DEF[c.statut] || {};
  const collab   = COLLABORATEURS.find(x => x.nom === c.fabrique_par);
  const ev       = PLANNING_EVENTS.find(e => e.id === evId);
  const urg      = c.urgence==='urgent'?'🔴 Urgent':c.urgence==='haute'?'🟠 Haute':'🟢 Normale';
  const collabOpts = COLLABORATEURS.map(x => `<option value="${x.id}"${x.id===collab?.id?' selected':''}>${x.nom}</option>`).join('');
  const statutOpts = STATUTS.map(s => `<option value="${s}"${s===c.statut?' selected':''}>${s}</option>`).join('');

  return `
  <div class="detail-tabs">
    <button class="detail-tab active" onclick="switchTab('info', this)">📋 Infos</button>
    <button class="detail-tab" onclick="switchTab('planning', this)">📅 Planning</button>
    <button class="detail-tab" onclick="switchTab('finance', this)">💰 Financier</button>
    <button class="detail-tab" onclick="switchTab('documents', this)">📎 Documents</button>
    <button class="detail-tab" onclick="switchTab('historique', this)">📜 Historique</button>
  </div>

  <div class="tab-content" id="tabInfo">
    <div class="detail-grid">
      <div class="detail-field"><span class="detail-label">Référence</span><span class="detail-val mono">${c.reference||'—'}</span></div>
      <div class="detail-field"><span class="detail-label">Client</span><span class="detail-val">${c.client||'—'}</span></div>
      <div class="detail-field"><span class="detail-label">Urgence</span><span class="detail-val">${urg}</span></div>
      <div class="detail-field"><span class="detail-label">Statut</span>
        <select class="detail-statut-sel" onchange="updateChantierStatut(${c.id}, this.value)">${statutOpts}</select>
      </div>
      <div class="detail-field"><span class="detail-label">Descriptif</span><span class="detail-val">${c.descriptif||'—'}</span></div>
      <div class="detail-field"><span class="detail-label">Traitement</span><span class="detail-val">${c.traitement||'—'}</span></div>
      <div class="detail-field"><span class="detail-label">Coloris RAL</span><span class="detail-val">${c.coloris_ral||'—'}</span></div>
      <div class="detail-field"><span class="detail-label">Nb colis</span><span class="detail-val">${c.nb_colis||'—'}</span></div>
      <div class="detail-field full-width"><span class="detail-label">Commentaire</span>
        <textarea class="detail-textarea" id="d_commentaire" rows="2">${c.commentaire||''}</textarea>
      </div>
    </div>
    <div class="detail-actions">
      <button class="btn-danger-sm" onclick="deleteChantier(${c.id},'${evId||''}')">🗑 Supprimer</button>
      <button class="btn-pdf-sm" onclick="exportDossierPDFInline(${c.id})">🖨 PDF A4</button>
      <button class="btn-devis-sm" onclick="openDevisFromDetail(${c.id})">📄 Devis</button>
      <button class="btn-primary-sm" onclick="saveDetailChantier(${c.id},'${evId||''}')">💾 Enregistrer</button>
    </div>
  </div>

  <div class="tab-content hidden" id="tabPlanning">
    <div class="detail-grid">
      <div class="detail-field"><span class="detail-label">Date commande</span><span class="detail-val mono">${c.date_commande||'—'}</span></div>
      <div class="detail-field"><span class="detail-label">Date livraison</span>
        <input type="date" class="detail-input" id="d_date_liv" value="${c.date_livraison||''}" onchange="autoAdjustPlanifDate(this)"/>
      </div>
      <div class="detail-field"><span class="detail-label">Planifié le</span>
        <input type="date" class="detail-input" id="d_planifie_le" value="${c.planifie_le||''}"/>
      </div>
      <div class="detail-field"><span class="detail-label">Fin production</span>
        <input type="date" class="detail-input" id="d_fin_prod" value="${c.fin_production||''}"/>
      </div>
      <div class="detail-field"><span class="detail-label">Heure début</span>
        <input type="time" class="detail-input" id="d_heure_start" value="${ev?.heure_start||'07:00'}" step="900"/>
      </div>
      <div class="detail-field"><span class="detail-label">Heure fin</span>
        <input type="time" class="detail-input" id="d_heure_end" value="${ev?.heure_end||'15:30'}" step="900"/>
      </div>
      <div class="detail-field"><span class="detail-label">Temps fab. (h)</span>
        <input type="number" class="detail-input" id="d_temps" value="${c.temps_fabrication||''}"/>
      </div>
      <div class="detail-field"><span class="detail-label">Collaborateur</span>
        <select class="detail-input" id="d_collab" onchange="updateEventCollab('${evId||''}', parseInt(this.value))">${collabOpts}</select>
      </div>
    </div>
    <div class="detail-actions">
      <button class="btn-primary-sm" onclick="updateChantier(${c.id},'${evId||''}')">💾 Enregistrer</button>
    </div>
  </div>

  <div class="tab-content hidden" id="tabFinance">
    <div class="detail-grid">
      <div class="detail-field"><span class="detail-label">Montant HT</span><span class="detail-val">${c.montant?c.montant+'€':'—'}</span></div>
      <div class="detail-field"><span class="detail-label">Coût matière</span><span class="detail-val">${c.cout_matiere?c.cout_matiere+'€':'—'}</span></div>
      <div class="detail-field"><span class="detail-label">Coût traitement</span><span class="detail-val">${c.cout_traitement?c.cout_traitement+'€':'—'}</span></div>
      <div class="detail-field"><span class="detail-label">Coût logistique</span><span class="detail-val">${c.cout_logistique?c.cout_logistique+'€':'—'}</span></div>
      ${c.montant && c.cout_matiere ? `<div class="detail-field full-width"><span class="detail-label">Marge estimée</span>
        <span class="detail-val" style="color:var(--green);font-weight:600">${(parseFloat(c.montant)-parseFloat(c.cout_matiere||0)-parseFloat(c.cout_traitement||0)-parseFloat(c.cout_logistique||0)).toFixed(0)}€</span>
      </div>` : ''}
    </div>
  </div>

  <div class="tab-content hidden" id="tabDocuments">
    <div style="margin-bottom:12px">
      <div class="doc-upload-zone" onclick="document.getElementById('docFileInput_${c.id}').click()">
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="color:var(--text-light);margin:0 auto 6px;display:block"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/></svg>
        <div style="font-size:13px;color:var(--text-muted)">Cliquer ou glisser pour joindre plans &amp; documents</div>
        <div style="font-size:11px;color:var(--text-light);margin-top:2px">PDF, DWG, DXF, PNG, JPG, DOC acceptés</div>
        <input type="file" id="docFileInput_${c.id}" style="display:none" multiple accept=".pdf,.dwg,.dxf,.png,.jpg,.jpeg,.doc,.docx" onchange="addDocFiles(${c.id},this)"/>
      </div>
      <div id="docFileList_${c.id}" style="margin-top:8px;display:flex;flex-direction:column;gap:4px"></div>
    </div>
    <div style="margin-top:16px;padding-top:12px;border-top:1px solid var(--border-lt)">
      <div style="font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:.5px;color:var(--text-light);margin-bottom:8px">Notes &amp; documents internes</div>
      <textarea class="detail-textarea" id="d_notes_${c.id}" rows="4" placeholder="Notes de fabrication, instructions spéciales, remarques chantier…">${c.notes||''}</textarea>
    </div>
    <div class="detail-actions">
      <button class="btn-pdf-sm" onclick="exportDossierPDFInline(${c.id})">🖨 Export PDF A4 complet</button>
      <button class="btn-devis-sm" onclick="openDevisFromDetail(${c.id})">📄 Générer devis</button>
    </div>
  </div>

  <div class="tab-content hidden" id="tabHistorique">
    <div class="historique-list">
      ${HISTORIQUE_EXEMPLE.map(h=>`<div class="histo-row">
        <span class="histo-date">${h.date} ${h.heure}</span>
        <span class="histo-statut">${h.statut}</span>
      </div>`).join('')}
    </div>
  </div>`;
}

function updateChantierStatut(id, newStatut) {
  const c = CHANTIERS.find(x => x.id === id);
  if (c) { c.statut = newStatut; renderView(); }
}
function updateEventCollab(evId, newCollabId) {
  if (!evId) return;
  const ev = PLANNING_EVENTS.find(e => e.id === evId);
  const collab = COLLABORATEURS.find(c => c.id === newCollabId);
  if (ev && collab) { ev.collaborateur_id = newCollabId; ev.color = collab.color; renderView(); }
}
function openReservationDetail(ev) {
  const collab = COLLABORATEURS.find(c => c.id === ev.collaborateur_id);
  document.getElementById('detailTitle').textContent = '🔒 Réservation';
  document.getElementById('detailBody').innerHTML = `
    <div class="detail-grid">
      <div class="detail-field full-width"><span class="detail-label">Titre</span><span class="detail-val">${ev.title}</span></div>
      <div class="detail-field"><span class="detail-label">Client</span><span class="detail-val">${ev.client||'—'}</span></div>
      <div class="detail-field"><span class="detail-label">Collaborateur</span><span class="detail-val">${collab?.nom||'—'}</span></div>
      <div class="detail-field"><span class="detail-label">Début</span><span class="detail-val mono">${ev.date_start} ${ev.heure_start||''}</span></div>
      <div class="detail-field"><span class="detail-label">Fin</span><span class="detail-val mono">${ev.date_end} ${ev.heure_end||''}</span></div>
    </div>
    <div class="detail-actions">
      <button class="btn-danger-sm" onclick="deleteEvent('${ev.id}');closeDetailModal()">🗑 Supprimer</button>
    </div>`;
  document.getElementById('detailOverlay').classList.add('open');
  document.getElementById('detailModal').classList.add('open');
}

function switchTab(tab, btn) {
  document.querySelectorAll('.detail-tab').forEach(b => b.classList.remove('active'));
  btn.classList.add('active');
  document.querySelectorAll('.tab-content').forEach(t => t.classList.add('hidden'));
  const map = { info:'tabInfo', planning:'tabPlanning', finance:'tabFinance', historique:'tabHistorique' };
  const el = document.getElementById(map[tab]);
  if (el) el.classList.remove('hidden');
}

function autoAdjustPlanifDate(input) {
  const livDate = input.value;
  if (!livDate) return;
  const planifEl = document.getElementById('d_planifie_le');
  const tempsEl  = document.getElementById('d_temps');
  if (!planifEl || !planifEl.value) {
    const lav = new Date(livDate);
    const heures = parseFloat(tempsEl?.value) || 8;
    const jours = Math.ceil(heures / 7.8);
    lav.setDate(lav.getDate() - jours - 3);
    advanceToWorkday(lav);
    planifEl.value = dateToStr(lav);
  }
}
function updateChantier(id, evId) {
  const c = CHANTIERS.find(x => x.id === id); if (!c) return;
  c.date_livraison  = document.getElementById('d_date_liv')?.value  || c.date_livraison;
  c.planifie_le     = document.getElementById('d_planifie_le')?.value || c.planifie_le;
  c.fin_production  = document.getElementById('d_fin_prod')?.value  || c.fin_production;
  c.temps_fabrication= document.getElementById('d_temps')?.value    || c.temps_fabrication;
  c.commentaire     = document.getElementById('d_commentaire')?.value|| c.commentaire;
  // Update event dates if evId exists
  const ev = PLANNING_EVENTS.find(e => e.id === evId);
  if (ev && c.planifie_le) {
    ev.date_start = c.planifie_le;
    ev.date_end   = c.fin_production || c.planifie_le;
  }
  renderView(); closeDetailModal(); showToast('✓ Dossier mis à jour');
}
function saveDetailChantier(id, evId) {
  const c = CHANTIERS.find(x => x.id === id); if (!c) return;
  c.commentaire = document.getElementById('d_commentaire')?.value || c.commentaire;
  closeDetailModal(); showToast('✓ Sauvegardé');
}
function deleteChantier(id, evId) {
  if (!confirm('Supprimer ce dossier ?')) return;
  const idx = CHANTIERS.findIndex(x => x.id === id);
  if (idx > -1) CHANTIERS.splice(idx, 1);
  PLANNING_EVENTS = PLANNING_EVENTS.filter(e => e.chantier_id !== id);
  closeDetailModal(); renderView(); updateIABadge(); renderSBQueueList();
  showToast('🗑 Dossier supprimé');
}
function deleteEvent(evId) {
  PLANNING_EVENTS = PLANNING_EVENTS.filter(e => e.id !== evId);
  iaEventIds.delete(evId);
  renderView();
  showToast('🗑 Événement supprimé');
}

// ==================== CLEAR PLANNING ====================
function clearIAPlanning() {
  PLANNING_EVENTS = PLANNING_EVENTS.filter(ev => !iaEventIds.has(ev.id));
  CHANTIERS.forEach(c => {
    if (c._iaScheduled) { c.planifie_le=''; c.fin_production=''; c.statut="A l'étude"; c.fabrique_par='Aucun'; delete c._iaScheduled; }
  });
  iaEventIds.clear(); iaGenerated=false; iaLastResults=null;
  renderView(); updateIABadge(); renderSBQueueList();
  document.getElementById('iaSuggestions').innerHTML = `<div class="ia-intro"><div class="ia-intro-icon">⚡</div><p>Planning IA effacé.</p></div>`;
}
function clearAllPlanning() {
  if (!confirm('Supprimer TOUT le planning (manuel + IA) ?')) return;
  PLANNING_EVENTS = [];
  CHANTIERS.forEach(c => { if(c._iaScheduled){ c.planifie_le=''; c.fin_production=''; c.statut="A l'étude"; c.fabrique_par='Aucun'; delete c._iaScheduled; } });
  iaEventIds.clear(); iaGenerated=false; iaLastResults=null;
  renderView(); updateIABadge(); renderSBQueueList();
  showToast('🗑 Tout le planning a été effacé');
}

function toggleDarkMode() {
  document.body.classList.toggle('dark');
  localStorage.setItem('darkMode', document.body.classList.contains('dark')?'1':'0');
}
function initDarkMode() {
  if (localStorage.getItem('darkMode')==='1') document.body.classList.add('dark');
}

function openMobileIAPanel() { openIAPlanningPanel(); }

function openNavDrawer() {
  document.getElementById('navDrawer').classList.add('open');
  document.getElementById('navOverlay').classList.add('open');
}
function closeNavDrawer() {
  document.getElementById('navDrawer').classList.remove('open');
  document.getElementById('navOverlay').classList.remove('open');
}
function toggleMobileSidebar() {
  const sb = document.getElementById('sidebar');
  sb.classList.toggle('sb-mobile-open');
  if (sb.classList.contains('sb-mobile-open')) {
    document.body.style.overflow = 'hidden';
  } else {
    document.body.style.overflow = '';
  }
}
function closeMobileSidebar() {
  document.getElementById('sidebar').classList.remove('sb-mobile-open');
  document.body.style.overflow = '';
}
function setMobileView(btn) {
  document.querySelectorAll('.mob-vpill').forEach(b => b.classList.remove('active'));
  btn.classList.add('active');
  currentView = btn.dataset.view;
  document.querySelectorAll('.sb-vpill').forEach(b => b.classList.toggle('active', b.dataset.view===currentView));
  renderView();
}
function initResponsive() {
  function apply() {
    const isMobile = window.innerWidth < 768;
    const sidebar = document.getElementById('sidebar');
    const main = document.getElementById('main');
    const fab = document.getElementById('fabCreate');
    if (isMobile) {
      sidebar.classList.add('sb-hidden-mobile');
      main.classList.add('sb-full');
      if (fab) fab.style.display = 'flex';
    } else {
      sidebar.classList.remove('sb-hidden-mobile', 'sb-mobile-open');
      main.classList.remove('sb-full');
      if (fab) fab.style.display = 'none';
    }
  }
  window.addEventListener('resize', apply); apply();
}
function toggleNavGroup(el) {
  const isOpen = el.classList.contains('open');
  el.classList.toggle('open', !isOpen);
  const items = el.nextElementSibling;
  if (items) {
    items.style.display = isOpen ? 'none' : '';
  }
}
function openDashboard() { window.open('dashboard.html','_blank'); }

// ==================== GESTION DES PAGES ====================

let CLIENTS_DB = [
  {id:1,raison_sociale:"SMF Serrurerie",    email:"serrurerie@smf.fr",   tel:"03 20 XX XX XX",ville:"Lille"},
  {id:2,raison_sociale:"SDA L",             email:"sda.l@sda.fr",        tel:"",ville:""},
  {id:3,raison_sociale:"SMF Industrie",     email:"industrie@smf.fr",    tel:"",ville:""},
  {id:4,raison_sociale:"Agence SMF Artois", email:"artois@smf.fr",       tel:"",ville:"Arras"},
  {id:5,raison_sociale:"SMF Collectivité",  email:"collectivite@smf.fr", tel:"",ville:""},
  {id:6,raison_sociale:"SDA",               email:"sda@sda.fr",          tel:"",ville:""},
  {id:7,raison_sociale:"Service Chantier CH",email:"ch@smf.fr",          tel:"",ville:""},
  {id:8,raison_sociale:"SMF Particulier",   email:"particulier@smf.fr",  tel:"",ville:""},
  {id:9,raison_sociale:"SDA RM",            email:"sda.rm@sda.fr",       tel:"",ville:""},
  {id:10,raison_sociale:"SMF METALLERIE COURCELLES",email:"courcelles@smf.fr",tel:"",ville:"Courcelles"},
];
let nextClientId = 11;

let CHARGES_AFFAIRE_DB = [
  {id:1,prenom:"MAXIME",nom:"MERCIER"},{id:2,prenom:"CHRISTOPHE",nom:"FREMINEUR"},{id:3,prenom:"SAMUEL",nom:"DUFOREAU"},
  {id:4,prenom:"MICKAEL",nom:"REYNAERT"},{id:5,prenom:"MAXIME",nom:"ROTRU"},{id:6,prenom:"MICKAEL",nom:"LOCUFIER"},
  {id:7,prenom:"MICKAEL",nom:"LIMOUSIN"},{id:8,prenom:"GREGORY",nom:"THOMAS"},{id:9,prenom:"JIMMY",nom:"HIMPENS"},
  {id:10,prenom:"FABRICE",nom:"CLEMENT"},{id:11,prenom:"FREDERIC",nom:"DAMBRINE"},{id:12,prenom:"GEOFFREY",nom:"DHENNIN"},
  {id:13,prenom:"SANEL",nom:"CORBIC"},{id:14,prenom:"MAXIME",nom:"CHATELAIN"},{id:15,prenom:"MAXIME",nom:"DILLIES"},
  {id:16,prenom:"FRANCOIS",nom:"DESTRUN"},{id:17,prenom:"VINCENT",nom:"MULLIER"},{id:18,prenom:"JEAN MICHEL",nom:"MAURIZI"},
  {id:19,prenom:"STEFAN",nom:"MAURIZI"},{id:20,prenom:"SEBASTIEN",nom:"LABARRE"},{id:21,prenom:"MHAMED",nom:"KOUCHA"},
  {id:22,prenom:"Nicolas",nom:"HURON"},{id:23,prenom:"NORDINE",nom:"FELLAH"},{id:24,prenom:"FREDERIC",nom:"BLONDEAU"},
  {id:25,prenom:"LUDIVINE",nom:"ANDRE"},{id:26,prenom:"JULIEN",nom:"DESPREZ"},{id:27,prenom:"BRYAN",nom:"DELHOUTE"},
  {id:28,prenom:"MICKAEL",nom:"MAILLARD"},{id:29,prenom:"ALEXANDRE",nom:"DALENNE"},{id:30,prenom:"FLORIAN",nom:"WALLERAND"},
  {id:31,prenom:"JULIEN",nom:"WILLEMS"},{id:32,prenom:"SYLVIE",nom:"DHOTE"},{id:33,prenom:"ALEXANDRE",nom:"BEATUS"},
  {id:34,prenom:"DANIEL",nom:"WACHOLSKI"},{id:35,prenom:"LORENA",nom:"FLINOIS"},{id:36,prenom:"DAMIEN",nom:"COLDITZ"},
  {id:37,prenom:"MAXIME",nom:"MALFAIT"},{id:38,prenom:"REMI ANTOINE",nom:"BERNIER"},
];
let nextCAId = 39;

// Familles articles avec ordre (comme l'appli originale)
let FAMILLES_DB = [
  {id:1,libelle:"Portail - Portillon",ordre:1},
  {id:2,libelle:"Autres ouvrages",ordre:2},
  {id:3,libelle:"Electro dépôt",ordre:3},
  {id:4,libelle:"Porte Forster ou Métallique",ordre:4},
  {id:5,libelle:"Tubes carrés",ordre:5},
  {id:6,libelle:"Tubes rectangles",ordre:6},
  {id:7,libelle:"Tubes ronds",ordre:7},
  {id:8,libelle:"Tôlerie",ordre:8},
  {id:9,libelle:"Pièces diverses",ordre:9},
  {id:10,libelle:"Laquage",ordre:10},
  {id:11,libelle:"SAV",ordre:11},
];
let nextFamilleId = 12;

// Articles complets avec famille et ordre
let ARTICLES_DB = [
  {id:1,article:"Local poubelle",famille:"Autres ouvrages",ordre:1},
  {id:2,article:"Coffret ARC",famille:"Pièces diverses",ordre:1},
  {id:3,article:"40x20",famille:"Tubes rectangles",ordre:1},
  {id:4,article:"Tôle plate",famille:"Tôlerie",ordre:1},
  {id:5,article:"Porte coulissante entrée",famille:"Electro dépôt",ordre:1},
  {id:6,article:"Portail battant ou Portillon ECO",famille:"Portail - Portillon",ordre:1},
  {id:7,article:"ø 18",famille:"Tubes ronds",ordre:1},
  {id:8,article:"20x20",famille:"Tubes carrés",ordre:1},
  {id:9,article:"Porte Forster Simple",famille:"Porte Forster ou Métallique",ordre:1},
  {id:10,article:"Laquage panneaux",famille:"Laquage",ordre:1},
  {id:11,article:"Modification",famille:"SAV",ordre:1},
  {id:12,article:"Porte Forster Double",famille:"Porte Forster ou Métallique",ordre:2},
  {id:13,article:"Laquage coulisse",famille:"Laquage",ordre:2},
  {id:14,article:"Refabrication",famille:"SAV",ordre:2},
  {id:15,article:"Local grillagée",famille:"Autres ouvrages",ordre:2},
  {id:16,article:"Bouchon",famille:"Pièces diverses",ordre:2},
  {id:17,article:"50x10",famille:"Tubes rectangles",ordre:2},
  {id:18,article:"Tôle 1 pli",famille:"Tôlerie",ordre:2},
  {id:19,article:"Porte coulissante barreaudée",famille:"Electro dépôt",ordre:2},
  {id:20,article:"Portail battant ou Portillon QUALI",famille:"Portail - Portillon",ordre:2},
  {id:21,article:"ø 20",famille:"Tubes ronds",ordre:2},
  {id:22,article:"25x25",famille:"Tubes carrés",ordre:2},
  {id:23,article:"30x30",famille:"Tubes carrés",ordre:3},
  {id:24,article:"Porte Forster Triple",famille:"Porte Forster ou Métallique",ordre:3},
  {id:25,article:"Laquage hublot",famille:"Laquage",ordre:3},
  {id:26,article:"Garde-corps",famille:"Autres ouvrages",ordre:3},
  {id:27,article:"Chapeau démontable",famille:"Pièces diverses",ordre:3},
  {id:28,article:"50x20",famille:"Tubes rectangles",ordre:3},
  {id:29,article:"Tôle 2 plis",famille:"Tôlerie",ordre:3},
  {id:30,article:"Porte IS 1 UP",famille:"Electro dépôt",ordre:3},
  {id:31,article:"Portail battant ou Portillon HERCULE",famille:"Portail - Portillon",ordre:3},
  {id:32,article:"ø 25",famille:"Tubes ronds",ordre:3},
  {id:33,article:"Portail coulissant ECO",famille:"Portail - Portillon",ordre:4},
  {id:34,article:"ø 30",famille:"Tubes ronds",ordre:4},
  {id:35,article:"40x40",famille:"Tubes carrés",ordre:4},
  {id:36,article:"Partie Fixe",famille:"Porte Forster ou Métallique",ordre:4},
  {id:37,article:"Façade boîte à lettres",famille:"Laquage",ordre:4},
  {id:38,article:"Escalier",famille:"Autres ouvrages",ordre:4},
  {id:39,article:"Sabot",famille:"Pièces diverses",ordre:4},
  {id:40,article:"50x30",famille:"Tubes rectangles",ordre:4},
  {id:41,article:"Tôle 3 plis",famille:"Tôlerie",ordre:4},
  {id:42,article:"Porte IS 2 UP",famille:"Electro dépôt",ordre:4},
  {id:43,article:"Tôle 4 plis",famille:"Tôlerie",ordre:5},
  {id:44,article:"Support panneaux drive",famille:"Electro dépôt",ordre:5},
  {id:45,article:"Portail coulissant QUALI",famille:"Portail - Portillon",ordre:5},
  {id:46,article:"ø 35",famille:"Tubes ronds",ordre:5},
  {id:47,article:"50x50",famille:"Tubes carrés",ordre:5},
  {id:48,article:"Imposte",famille:"Porte Forster ou Métallique",ordre:5},
  {id:49,article:"Stick de retouche",famille:"Laquage",ordre:5},
  {id:50,article:"Carport",famille:"Autres ouvrages",ordre:5},
  {id:51,article:"Chaise moteur",famille:"Pièces diverses",ordre:5},
  {id:52,article:"60x30",famille:"Tubes rectangles",ordre:5},
  {id:53,article:"Rail à sceller",famille:"Pièces diverses",ordre:6},
  {id:54,article:"60x40",famille:"Tubes rectangles",ordre:6},
  {id:55,article:"Plat",famille:"Tôlerie",ordre:6},
  {id:56,article:"Parc à chariot",famille:"Electro dépôt",ordre:6},
  {id:57,article:"ø 42.4",famille:"Tubes ronds",ordre:6},
  {id:58,article:"Portail coulissant HERCULE",famille:"Portail - Portillon",ordre:6},
  {id:59,article:"60x60",famille:"Tubes carrés",ordre:6},
  {id:60,article:"Pareclose",famille:"Porte Forster ou Métallique",ordre:6},
  {id:61,article:"Pot de retouche",famille:"Laquage",ordre:6},
  {id:62,article:"Auvent",famille:"Autres ouvrages",ordre:6},
  {id:63,article:"Rail à fixer",famille:"Pièces diverses",ordre:7},
  {id:64,article:"80x40",famille:"Tubes rectangles",ordre:7},
  {id:65,article:"Cornière",famille:"Tôlerie",ordre:7},
  {id:66,article:"Protection porte",famille:"Electro dépôt",ordre:7},
  {id:67,article:"ø 50",famille:"Tubes ronds",ordre:7},
  {id:68,article:"Portail autoporté ECO",famille:"Portail - Portillon",ordre:7},
  {id:69,article:"70x70",famille:"Tubes carrés",ordre:7},
  {id:70,article:"Porte Métallique",famille:"Porte Forster ou Métallique",ordre:7},
  {id:71,article:"Laquage Profil",famille:"Laquage",ordre:7},
  {id:72,article:"Plateforme",famille:"Autres ouvrages",ordre:7},
  {id:73,article:"Herse défensive",famille:"Pièces diverses",ordre:8},
  {id:74,article:"80x50",famille:"Tubes rectangles",ordre:8},
  {id:75,article:"Equerre",famille:"Tôlerie",ordre:8},
  {id:76,article:"Chevêtre",famille:"Electro dépôt",ordre:8},
  {id:77,article:"ø 80",famille:"Tubes ronds",ordre:8},
  {id:78,article:"Portail autoporté QUALI",famille:"Portail - Portillon",ordre:8},
  {id:79,article:"80x80",famille:"Tubes carrés",ordre:8},
  {id:80,article:"Pareclose",famille:"Laquage",ordre:8},
  {id:81,article:"Portique",famille:"Autres ouvrages",ordre:8},
  {id:82,article:"Grille barreaudée",famille:"Autres ouvrages",ordre:9},
  {id:83,article:"Rail au sol pour portail coulissant",famille:"Pièces diverses",ordre:9},
  {id:84,article:"100x30",famille:"Tubes rectangles",ordre:9},
  {id:85,article:"Tôle perforée",famille:"Tôlerie",ordre:9},
  {id:86,article:"Grille",famille:"Electro dépôt",ordre:9},
  {id:87,article:"ø 88.9",famille:"Tubes ronds",ordre:9},
  {id:88,article:"Portail autoporté HERCULE",famille:"Portail - Portillon",ordre:9},
  {id:89,article:"90x90",famille:"Tubes carrés",ordre:9},
  {id:90,article:"Grille en maille",famille:"Autres ouvrages",ordre:10},
  {id:91,article:"Création ROT1IGEA",famille:"Pièces diverses",ordre:10},
  {id:92,article:"100x40",famille:"Tubes rectangles",ordre:10},
  {id:93,article:"Seuil inox brossé",famille:"Tôlerie",ordre:10},
  {id:94,article:"Kit Electro dépôt",famille:"Electro dépôt",ordre:10},
  {id:95,article:"ø 101.6",famille:"Tubes ronds",ordre:10},
  {id:96,article:"Partie Fixe",famille:"Portail - Portillon",ordre:10},
  {id:97,article:"100x100",famille:"Tubes carrés",ordre:10},
];
let nextArticleId = 98;

let _pageModal = null; // modal inline dans la page

function openPage(section) {
  document.getElementById('pageOverlay').classList.remove('hidden');
  _pageModal = null;
  if (section==='clients')    renderClientsPage();
  else if (section==='personnel')  renderPersonnelPage();
  else if (section==='articles')   renderArticlesPage('familles');
  else if (section==='chantiers')  renderChantiersPage();
}
function closePage() {
  document.getElementById('pageOverlay').classList.add('hidden');
}

// ── MODAL INLINE (pour Ajouter famille / Ajouter article) ──
function showPageModal(html) {
  let el = document.getElementById('inlinePageModal');
  if (!el) {
    el = document.createElement('div');
    el.id = 'inlinePageModal';
    el.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,.45);z-index:500;display:flex;align-items:center;justify-content:center;';
    document.body.appendChild(el);
  }
  el.innerHTML = `<div style="background:var(--surface);border-radius:12px;padding:28px;width:min(440px,94vw);box-shadow:0 8px 40px rgba(0,0,0,.22)">${html}</div>`;
  el.style.display = 'flex';
}
function closePageModal() {
  const el = document.getElementById('inlinePageModal');
  if (el) el.style.display = 'none';
}

// ── CLIENTS ──
function renderClientsPage(tab='list', search='') {
  document.getElementById('pageTitle').textContent = '🏢 Clients';
  document.getElementById('pageSubtitle').textContent = CLIENTS_DB.length + ' clients';
  document.getElementById('pageHeaderRight').innerHTML = `<button class="btn-add-row" onclick="renderClientsPage('create')">➕ Créer un client</button>`;
  const sl = search.toLowerCase();
  const filtered = CLIENTS_DB.filter(c => !search || c.raison_sociale.toLowerCase().includes(sl) || (c.email||'').toLowerCase().includes(sl));
  document.getElementById('pageBody').innerHTML = `
    <div class="page-tabs">
      <button class="page-tab ${tab==='list'?'active':''}" onclick="renderClientsPage('list')">📋 Liste des clients</button>
      <button class="page-tab ${tab==='create'?'active':''}" onclick="renderClientsPage('create')">➕ Créer</button>
    </div>
    ${tab==='list' ? `
      <div class="page-search"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
        <input type="text" id="pgSearch" placeholder="Raison sociale, email…" value="${search}" oninput="renderClientsPage('list',this.value)"/></div>
      <div style="background:var(--surface);border-radius:var(--r);overflow:hidden;box-shadow:0 1px 4px rgba(0,0,0,.06)">
        <table class="page-table"><thead><tr><th>#</th><th>Raison sociale</th><th>Email</th><th>Téléphone</th><th>Ville</th><th>Dossiers</th></tr></thead>
        <tbody>${filtered.map(c=>{const n=CHANTIERS.filter(x=>x.client===c.raison_sociale).length;return`<tr>
          <td class="mono" style="color:var(--text-muted)">${c.id}</td>
          <td style="font-weight:600">${c.raison_sociale}</td>
          <td style="color:var(--text-muted)">${c.email||'—'}</td>
          <td style="color:var(--text-muted)">${c.tel||'—'}</td>
          <td style="color:var(--text-muted)">${c.ville||'—'}</td>
          <td><b style="color:var(--accent)">${n}</b></td></tr>`;}).join('')}
        ${filtered.length===0?'<tr><td colspan="6" style="text-align:center;padding:24px;color:var(--text-muted)">Aucun résultat</td></tr>':''}</tbody></table></div>
    ` : `
      <div style="max-width:520px;background:var(--surface);border-radius:var(--r);padding:24px;box-shadow:0 1px 4px rgba(0,0,0,.06)">
        <h3 style="font-size:15px;font-weight:700;margin-bottom:16px">Nouveau client</h3>
        <div class="form-grid form-compact">
          <div class="form-group full-width"><label>Raison sociale *</label><input type="text" id="nc_raison" placeholder="SMF Serrurerie Nord"/></div>
          <div class="form-group full-width"><label>Email</label><input type="email" id="nc_email" placeholder="contact@client.fr"/></div>
          <div class="form-group"><label>Téléphone</label><input type="tel" id="nc_tel" placeholder="03 XX XX XX XX"/></div>
          <div class="form-group"><label>Ville</label><input type="text" id="nc_ville" placeholder="Lille"/></div>
        </div>
        <div style="margin-top:16px;display:flex;gap:8px">
          <button class="btn-add-row" onclick="saveNewClient()">✓ Créer</button>
          <button class="btn-secondary-sm" onclick="renderClientsPage('list')">Annuler</button>
        </div>
      </div>`}`;
}
function saveNewClient() {
  const rs = document.getElementById('nc_raison')?.value.trim();
  if (!rs) { showToast('⚠ Raison sociale obligatoire', true); return; }
  CLIENTS_DB.push({id:nextClientId++,raison_sociale:rs,email:document.getElementById('nc_email')?.value.trim()||'',tel:document.getElementById('nc_tel')?.value.trim()||'',ville:document.getElementById('nc_ville')?.value.trim()||''});
  populateClientFilter(); showToast('✓ Client créé'); renderClientsPage('list');
}

// ── PERSONNEL ──
function renderPersonnelPage(tab='charges', search='') {
  document.getElementById('pageTitle').textContent = '👷 Personnel';
  document.getElementById('pageSubtitle').textContent = 'Chargés d\'affaire & personnel atelier';
  const sl = search.toLowerCase();
  const filtCA = CHARGES_AFFAIRE_DB.filter(p=>!search||p.prenom.toLowerCase().includes(sl)||p.nom.toLowerCase().includes(sl));
  const filtCo = COLLABORATEURS.filter(c=>!search||c.nom.toLowerCase().includes(sl));
  const addBtn = tab==='charges'
    ? `<button class="btn-add-row" onclick="showAddCAModal()">➕ Ajouter</button>`
    : `<button class="btn-add-row" onclick="showAddCollabModal()">➕ Ajouter</button>`;
  document.getElementById('pageHeaderRight').innerHTML = addBtn;
  document.getElementById('pageBody').innerHTML = `
    <div class="page-tabs">
      <button class="page-tab ${tab==='charges'?'active':''}" onclick="renderPersonnelPage('charges')">👔 Chargés d'affaire (${CHARGES_AFFAIRE_DB.length})</button>
      <button class="page-tab ${tab==='atelier'?'active':''}" onclick="renderPersonnelPage('atelier')">🔧 Personnel atelier (${COLLABORATEURS.length})</button>
    </div>
    <div class="page-search"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
      <input type="text" id="pgSearch" placeholder="Rechercher…" value="${search}" oninput="renderPersonnelPage('${tab}',this.value)"/></div>
    ${tab==='charges' ? `
      <div style="background:var(--surface);border-radius:var(--r);overflow:hidden;box-shadow:0 1px 4px rgba(0,0,0,.06)">
        <table class="page-table"><thead><tr><th>#</th><th>Prénom</th><th>Nom</th><th>Dossiers</th></tr></thead>
        <tbody>${filtCA.map(p=>{const n=CHANTIERS.filter(c=>c.charge_affaire&&(c.charge_affaire.toUpperCase().includes(p.nom.toUpperCase()))).length;
          return`<tr><td class="mono" style="color:var(--text-muted)">${p.id}</td><td>${p.prenom}</td><td style="font-weight:600">${p.nom}</td><td><b style="color:var(--accent)">${n}</b></td></tr>`;}).join('')}
        ${filtCA.length===0?'<tr><td colspan="4" style="text-align:center;padding:24px;color:var(--text-muted)">Aucun résultat</td></tr>':''}</tbody></table></div>
    ` : `
      <div style="background:var(--surface);border-radius:var(--r);overflow:hidden;box-shadow:0 1px 4px rgba(0,0,0,.06)">
        <table class="page-table"><thead><tr><th>Collaborateur</th><th>Compétences</th><th>Dossiers planifiés</th></tr></thead>
        <tbody>${filtCo.map(c=>{const n=PLANNING_EVENTS.filter(ev=>ev.collaborateur_id===c.id).length;
          return`<tr><td><span style="display:inline-block;width:10px;height:10px;border-radius:50%;background:${c.color};margin-right:8px;vertical-align:middle"></span><b>${c.nom}</b></td>
          <td>${(c.skills||[]).map(s=>`<span style="font-size:11px;background:var(--accent-lt);color:var(--accent);padding:2px 7px;border-radius:100px;margin-right:4px;font-weight:600">${s}</span>`).join('')}</td>
          <td><b style="color:var(--accent)">${n}</b></td></tr>`;}).join('')}</tbody></table></div>`}`;
}
function showAddCAModal() {
  showPageModal(`
    <h3 style="font-size:15px;font-weight:700;margin-bottom:18px">Ajouter un chargé d'affaire</h3>
    <div style="display:flex;flex-direction:column;gap:12px">
      <div><label style="font-size:11px;font-weight:700;color:var(--text-muted);text-transform:uppercase;letter-spacing:.4px;display:block;margin-bottom:4px">Prénom</label><input type="text" id="m_ca_prenom" style="width:100%;padding:8px 12px;border:1.5px solid var(--border);border-radius:8px;font-size:13px;font-family:var(--font);outline:none" placeholder="MAXIME"/></div>
      <div><label style="font-size:11px;font-weight:700;color:var(--text-muted);text-transform:uppercase;letter-spacing:.4px;display:block;margin-bottom:4px">Nom</label><input type="text" id="m_ca_nom" style="width:100%;padding:8px 12px;border:1.5px solid var(--border);border-radius:8px;font-size:13px;font-family:var(--font);outline:none" placeholder="DUPONT"/></div>
    </div>
    <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:20px">
      <button class="btn-secondary-sm" onclick="closePageModal()">Fermer</button>
      <button class="btn-add-row" onclick="saveNewCA()">Ajouter</button>
    </div>`);
}
function saveNewCA() {
  const pr = document.getElementById('m_ca_prenom')?.value.trim().toUpperCase();
  const no = document.getElementById('m_ca_nom')?.value.trim().toUpperCase();
  if (!pr||!no) { showToast('⚠ Prénom et Nom obligatoires', true); return; }
  CHARGES_AFFAIRE_DB.push({id:nextCAId++,prenom:pr,nom:no});
  closePageModal(); showToast('✓ Chargé d\'affaire ajouté'); renderPersonnelPage('charges');
}
function showAddCollabModal() {
  const colors = ['#4A90D9','#E67E22','#2ECC71','#E74C3C','#9B59B6','#F39C12','#1ABC9C','#3498DB','#E91E63','#00BCD4','#8BC34A','#FF5722'];
  showPageModal(`
    <h3 style="font-size:15px;font-weight:700;margin-bottom:18px">Ajouter un collaborateur atelier</h3>
    <div style="display:flex;flex-direction:column;gap:12px">
      <div><label style="font-size:11px;font-weight:700;color:var(--text-muted);text-transform:uppercase;letter-spacing:.4px;display:block;margin-bottom:4px">Nom complet</label><input type="text" id="m_co_nom" style="width:100%;padding:8px 12px;border:1.5px solid var(--border);border-radius:8px;font-size:13px;font-family:var(--font);outline:none" placeholder="Prénom Nom"/></div>
      <div><label style="font-size:11px;font-weight:700;color:var(--text-muted);text-transform:uppercase;letter-spacing:.4px;display:block;margin-bottom:4px">Compétence principale</label>
        <select id="m_co_skill" style="width:100%;padding:8px 12px;border:1.5px solid var(--border);border-radius:8px;font-size:13px;font-family:var(--font)">
          ${Object.keys(SKILLS_DEF).map(s=>`<option>${s}</option>`).join('')}
        </select></div>
      <div><label style="font-size:11px;font-weight:700;color:var(--text-muted);text-transform:uppercase;letter-spacing:.4px;display:block;margin-bottom:4px">Couleur</label>
        <select id="m_co_color" style="width:100%;padding:8px 12px;border:1.5px solid var(--border);border-radius:8px;font-size:13px;font-family:var(--font)">
          ${colors.map(c=>`<option value="${c}" style="background:${c};color:#fff">${c}</option>`).join('')}
        </select></div>
    </div>
    <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:20px">
      <button class="btn-secondary-sm" onclick="closePageModal()">Fermer</button>
      <button class="btn-add-row" onclick="saveNewCollab()">Ajouter</button>
    </div>`);
}
function saveNewCollab() {
  const nom = document.getElementById('m_co_nom')?.value.trim();
  const skill = document.getElementById('m_co_skill')?.value;
  const color = document.getElementById('m_co_color')?.value;
  if (!nom) { showToast('⚠ Nom obligatoire', true); return; }
  const newId = Math.max(...COLLABORATEURS.map(c=>c.id),0)+1;
  COLLABORATEURS.push({id:newId,nom,skills:[skill],color});
  checkedCollabs.add(newId);
  renderCollabList(); populateCollabFilter();
  closePageModal(); showToast('✓ Collaborateur ajouté'); renderPersonnelPage('atelier');
}

// ── ARTICLES ──
function renderArticlesPage(tab='familles', search='') {
  document.getElementById('pageTitle').textContent = tab==='familles'?'Familles articles':'Articles';
  document.getElementById('pageSubtitle').textContent = tab==='familles'
    ? FAMILLES_DB.length+' familles' : ARTICLES_DB.length+' articles';
  document.getElementById('pageHeaderRight').innerHTML = `<button class="btn-add-row" onclick="${tab==='familles'?'showAddFamilleModal()':'showAddArticleModal()'}">➕ Ajouter</button>`;

  const sl = search.toLowerCase();
  const filtFam = FAMILLES_DB.filter(f=>!search||f.libelle.toLowerCase().includes(sl)).sort((a,b)=>a.ordre-b.ordre);
  const filtArt = ARTICLES_DB.filter(a=>!search||a.article.toLowerCase().includes(sl)||a.famille.toLowerCase().includes(sl)).sort((a,b)=>a.ordre-b.ordre||a.article.localeCompare(b.article));

  document.getElementById('pageBody').innerHTML = `
    <div class="page-tabs">
      <button class="page-tab ${tab==='familles'?'active':''}" onclick="renderArticlesPage('familles')">🗂 Familles articles</button>
      <button class="page-tab ${tab==='articles'?'active':''}" onclick="renderArticlesPage('articles')">📦 Articles</button>
    </div>
    <div class="page-search"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
      <input type="text" id="pgSearch" placeholder="Rechercher…" value="${search}" oninput="renderArticlesPage('${tab}',this.value)"/></div>

    ${tab==='familles' ? `
      <div style="background:var(--surface);border-radius:var(--r);overflow:hidden;box-shadow:0 1px 4px rgba(0,0,0,.06)">
        <table class="page-table">
          <thead><tr><th style="width:50%">Famille</th><th style="width:15%">Ordre</th><th>#</th></tr></thead>
          <tbody>${filtFam.map(f=>`<tr>
            <td style="font-weight:500">${f.libelle}</td>
            <td class="mono" style="color:var(--text-muted)">${f.ordre}</td>
            <td style="white-space:nowrap">
              <button class="btn-tbl-del" onclick="deleteFamille(${f.id})">Supprimer</button>
              <button class="btn-tbl-mod" onclick="showEditFamilleModal(${f.id})">Modifier</button>
            </td></tr>`).join('')}
          ${filtFam.length===0?'<tr><td colspan="3" style="text-align:center;padding:24px;color:var(--text-muted)">Aucune famille</td></tr>':''}</tbody></table></div>
    ` : `
      <div style="background:var(--surface);border-radius:var(--r);overflow:hidden;box-shadow:0 1px 4px rgba(0,0,0,.06)">
        <table class="page-table">
          <thead><tr><th style="width:40%">Article</th><th style="width:30%">Famille</th><th style="width:10%">Ordre</th><th>#</th></tr></thead>
          <tbody>${filtArt.map(a=>`<tr>
            <td style="font-weight:500">${a.article}</td>
            <td style="color:var(--text-muted);font-size:12px">${a.famille}</td>
            <td class="mono" style="color:var(--text-muted)">${a.ordre}</td>
            <td style="white-space:nowrap">
              <button class="btn-tbl-del" onclick="deleteArticle(${a.id})">Supprimer</button>
              <button class="btn-tbl-mod" onclick="showEditArticleModal(${a.id})">Modifier</button>
            </td></tr>`).join('')}
          ${filtArt.length===0?'<tr><td colspan="4" style="text-align:center;padding:24px;color:var(--text-muted)">Aucun article</td></tr>':''}</tbody></table></div>`}`;
}

// Modal Ajouter famille
function showAddFamilleModal(editId=null) {
  const f = editId ? FAMILLES_DB.find(x=>x.id===editId) : null;
  showPageModal(`
    <h3 style="font-size:15px;font-weight:700;margin-bottom:18px">${f?'Modifier la famille':'Ajouter une famille'}</h3>
    <div style="display:flex;flex-direction:column;gap:12px">
      <div><label style="font-size:12px;font-weight:600;color:var(--text);display:block;margin-bottom:5px">Libellé</label>
        <input type="text" id="m_fam_lib" value="${f?f.libelle:''}" style="width:100%;padding:9px 12px;border:1.5px solid var(--border);border-radius:8px;font-size:13px;font-family:var(--font);outline:none"/></div>
      <div><label style="font-size:12px;font-weight:600;color:var(--text);display:block;margin-bottom:5px">Ordre</label>
        <input type="number" id="m_fam_ord" value="${f?f.ordre:FAMILLES_DB.length+1}" style="width:100%;padding:9px 12px;border:1.5px solid var(--border);border-radius:8px;font-size:13px;font-family:var(--font);outline:none"/></div>
    </div>
    <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:20px">
      <button class="btn-secondary-sm" onclick="closePageModal()">Fermer</button>
      <button class="btn-add-row" onclick="saveFamille(${editId||'null'})">${f?'Enregistrer':'Ajouter'}</button>
    </div>`);
}
function showEditFamilleModal(id) { showAddFamilleModal(id); }
function saveFamille(editId) {
  const lib = document.getElementById('m_fam_lib')?.value.trim();
  const ord = parseInt(document.getElementById('m_fam_ord')?.value)||1;
  if (!lib) { showToast('⚠ Libellé obligatoire', true); return; }
  if (editId) {
    const f = FAMILLES_DB.find(x=>x.id===editId);
    if (f) { f.libelle=lib; f.ordre=ord; }
  } else {
    FAMILLES_DB.push({id:nextFamilleId++,libelle:lib,ordre:ord});
  }
  closePageModal(); showToast(editId?'✓ Famille modifiée':'✓ Famille ajoutée'); renderArticlesPage('familles');
}
function deleteFamille(id) {
  const f = FAMILLES_DB.find(x=>x.id===id);
  if (!f) return;
  if (!confirm(`Supprimer la famille "${f.libelle}" ?`)) return;
  FAMILLES_DB = FAMILLES_DB.filter(x=>x.id!==id);
  showToast('Famille supprimée'); renderArticlesPage('familles');
}

// Modal Ajouter article
function showAddArticleModal(editId=null) {
  const a = editId ? ARTICLES_DB.find(x=>x.id===editId) : null;
  const famOpts = FAMILLES_DB.sort((x,y)=>x.ordre-y.ordre).map(f=>`<option value="${f.libelle}" ${a&&a.famille===f.libelle?'selected':''}>${f.libelle}</option>`).join('');
  showPageModal(`
    <h3 style="font-size:15px;font-weight:700;margin-bottom:18px">${a?'Modifier l\'article':'Ajouter un article'}</h3>
    <div style="display:flex;flex-direction:column;gap:12px">
      <div><label style="font-size:12px;font-weight:600;color:var(--text);display:block;margin-bottom:5px">Famille</label>
        <select id="m_art_fam" style="width:100%;padding:9px 12px;border:1.5px solid var(--border);border-radius:8px;font-size:13px;font-family:var(--font);outline:none">${famOpts}</select></div>
      <div><label style="font-size:12px;font-weight:600;color:var(--text);display:block;margin-bottom:5px">Libellé</label>
        <input type="text" id="m_art_lib" value="${a?a.article:''}" style="width:100%;padding:9px 12px;border:1.5px solid var(--border);border-radius:8px;font-size:13px;font-family:var(--font);outline:none"/></div>
      <div><label style="font-size:12px;font-weight:600;color:var(--text);display:block;margin-bottom:5px">Ordre</label>
        <input type="number" id="m_art_ord" value="${a?a.ordre:1}" style="width:100%;padding:9px 12px;border:1.5px solid var(--border);border-radius:8px;font-size:13px;font-family:var(--font);outline:none"/></div>
    </div>
    <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:20px">
      <button class="btn-secondary-sm" onclick="closePageModal()">Fermer</button>
      <button class="btn-add-row" onclick="saveArticle(${editId||'null'})">${a?'Enregistrer':'Ajouter'}</button>
    </div>`);
}
function showEditArticleModal(id) { showAddArticleModal(id); }
function saveArticle(editId) {
  const lib = document.getElementById('m_art_lib')?.value.trim();
  const fam = document.getElementById('m_art_fam')?.value;
  const ord = parseInt(document.getElementById('m_art_ord')?.value)||1;
  if (!lib) { showToast('⚠ Libellé obligatoire', true); return; }
  if (editId) {
    const a = ARTICLES_DB.find(x=>x.id===editId);
    if (a) { a.article=lib; a.famille=fam; a.ordre=ord; }
  } else {
    ARTICLES_DB.push({id:nextArticleId++,article:lib,famille:fam,ordre:ord});
  }
  closePageModal(); showToast(editId?'✓ Article modifié':'✓ Article ajouté'); renderArticlesPage('articles');
}
function deleteArticle(id) {
  const a = ARTICLES_DB.find(x=>x.id===id);
  if (!a) return;
  if (!confirm(`Supprimer l'article "${a.article}" ?`)) return;
  ARTICLES_DB = ARTICLES_DB.filter(x=>x.id!==id);
  showToast('Article supprimé'); renderArticlesPage('articles');
}

// ── CHANTIERS PAGE avec filtres avancés ──
function renderChantiersPage(opts={}) {
  document.getElementById('pageTitle').textContent = '📋 Mes chantiers';
  document.getElementById('pageHeaderRight').innerHTML = `<button class="btn-add-row" onclick="openCreateModal('chantier')">➕ Nouveau dossier</button>`;

  const numero   = opts.numero   || '';
  const ref      = opts.ref      || '';
  const client   = opts.client   || '';
  const statut   = opts.statut   || '';
  const livFrom  = opts.livFrom  || '';
  const livTo    = opts.livTo    || '';
  const finFrom  = opts.finFrom  || '';
  const finTo    = opts.finTo    || '';

  const filtered = CHANTIERS.filter(c => {
    if (numero && !String(c.id).includes(numero)) return false;
    if (ref    && !(c.reference||'').toLowerCase().includes(ref.toLowerCase())) return false;
    if (client && c.client !== client) return false;
    if (statut && c.statut !== statut) return false;
    if (livFrom && c.date_livraison && c.date_livraison < livFrom) return false;
    if (livTo   && c.date_livraison && c.date_livraison > livTo)   return false;
    if (finFrom && c.fin_production && c.fin_production < finFrom) return false;
    if (finTo   && c.fin_production && c.fin_production > finTo)   return false;
    return true;
  });

  const clientOpts = ['', ...new Set(CHANTIERS.map(c=>c.client).filter(Boolean))].map(cl=>`<option value="${cl}" ${client===cl?'selected':''}>${cl||'Tous'}</option>`).join('');
  const statutOpts = ['', ...Object.keys(STATUTS_DEF)].map(s=>`<option value="${s}" ${statut===s?'selected':''}>${s||'Tous'}</option>`).join('');

  document.getElementById('pageSubtitle').textContent = filtered.length + ' / ' + CHANTIERS.length + ' dossiers';

  document.getElementById('pageBody').innerHTML = `
    <div style="background:var(--surface);border-radius:var(--r);padding:14px 16px;margin-bottom:14px;box-shadow:0 1px 4px rgba(0,0,0,.06)">
      <div style="display:grid;grid-template-columns:1fr 2fr 1fr 1fr;gap:10px;margin-bottom:10px">
        <div><label style="font-size:10px;font-weight:700;color:var(--text-light);text-transform:uppercase;letter-spacing:.4px;display:block;margin-bottom:4px">Numéro</label>
          <input type="text" id="f_num" value="${numero}" placeholder="256…" style="width:100%;padding:7px 10px;border:1.5px solid var(--border);border-radius:7px;font-size:13px;font-family:var(--font)" oninput="applyChantierFilters()"/></div>
        <div><label style="font-size:10px;font-weight:700;color:var(--text-light);text-transform:uppercase;letter-spacing:.4px;display:block;margin-bottom:4px">Référence</label>
          <input type="text" id="f_ref" value="${ref}" placeholder="SERR-AF…" style="width:100%;padding:7px 10px;border:1.5px solid var(--border);border-radius:7px;font-size:13px;font-family:var(--font)" oninput="applyChantierFilters()"/></div>
        <div><label style="font-size:10px;font-weight:700;color:var(--text-light);text-transform:uppercase;letter-spacing:.4px;display:block;margin-bottom:4px">Client</label>
          <select id="f_cli" style="width:100%;padding:7px 10px;border:1.5px solid var(--border);border-radius:7px;font-size:13px;font-family:var(--font)" onchange="applyChantierFilters()">${clientOpts}</select></div>
        <div><label style="font-size:10px;font-weight:700;color:var(--text-light);text-transform:uppercase;letter-spacing:.4px;display:block;margin-bottom:4px">Statut</label>
          <select id="f_sta" style="width:100%;padding:7px 10px;border:1.5px solid var(--border);border-radius:7px;font-size:13px;font-family:var(--font)" onchange="applyChantierFilters()">${statutOpts}</select></div>
      </div>
      <div style="display:grid;grid-template-columns:1fr 1fr 1fr 1fr auto;gap:10px;align-items:end">
        <div><label style="font-size:10px;font-weight:700;color:var(--text-light);text-transform:uppercase;letter-spacing:.4px;display:block;margin-bottom:4px">Livraison depuis</label>
          <input type="date" id="f_livf" value="${livFrom}" style="width:100%;padding:7px 10px;border:1.5px solid var(--border);border-radius:7px;font-size:13px;font-family:var(--font)" onchange="applyChantierFilters()"/></div>
        <div><label style="font-size:10px;font-weight:700;color:var(--text-light);text-transform:uppercase;letter-spacing:.4px;display:block;margin-bottom:4px">Livraison jusqu'au</label>
          <input type="date" id="f_livt" value="${livTo}" style="width:100%;padding:7px 10px;border:1.5px solid var(--border);border-radius:7px;font-size:13px;font-family:var(--font)" onchange="applyChantierFilters()"/></div>
        <div><label style="font-size:10px;font-weight:700;color:var(--text-light);text-transform:uppercase;letter-spacing:.4px;display:block;margin-bottom:4px">Fin prod. depuis</label>
          <input type="date" id="f_finf" value="${finFrom}" style="width:100%;padding:7px 10px;border:1.5px solid var(--border);border-radius:7px;font-size:13px;font-family:var(--font)" onchange="applyChantierFilters()"/></div>
        <div><label style="font-size:10px;font-weight:700;color:var(--text-light);text-transform:uppercase;letter-spacing:.4px;display:block;margin-bottom:4px">Fin prod. jusqu'au</label>
          <input type="date" id="f_fint" value="${finTo}" style="width:100%;padding:7px 10px;border:1.5px solid var(--border);border-radius:7px;font-size:13px;font-family:var(--font)" onchange="applyChantierFilters()"/></div>
        <button class="btn-secondary-sm" onclick="renderChantiersPage({})">Réinitialiser</button>
      </div>
    </div>

    <div style="background:var(--surface);border-radius:var(--r);overflow:hidden;box-shadow:0 1px 4px rgba(0,0,0,.06)">
      <table class="page-table">
        <thead><tr>
          <th style="cursor:pointer">Numéro</th>
          <th>Référence</th>
          <th>Client</th>
          <th>Date commande</th>
          <th>Fin de production</th>
          <th>Livraison souhaitée</th>
          <th>#</th>
          <th>Statut</th>
        </tr></thead>
        <tbody>${filtered.slice(0,100).map(c=>{
          const urgColor = {urgent:'var(--red)',haute:'var(--orange)',normale:'var(--green)'}[c.urgence]||'';
          return`<tr>
            <td class="mono" style="font-weight:600;color:${urgColor}">${c.id}</td>
            <td style="font-weight:500;max-width:240px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${c.reference||'—'}</td>
            <td style="color:var(--text-muted);font-size:12px">${c.client||'—'}</td>
            <td style="font-size:12px;color:var(--text-muted)">${c.date_commande||'—'}</td>
            <td style="font-size:12px;color:var(--text-muted)">${c.fin_production||'—'}</td>
            <td style="font-size:12px;${c.date_livraison&&c.date_livraison<new Date().toISOString().slice(0,10)?'color:var(--red);font-weight:600':'color:var(--text-muted)'}">${c.date_livraison||'—'}</td>
            <td style="white-space:nowrap">
              <button class="btn-tbl-mod" onclick="closePage();openChantierDetail(${c.id})">Détail</button>
              <button class="btn-tbl-mod" style="background:#059669" onclick="exportDossierPDF_id(${c.id})">Imprimer</button>
            </td>
            <td><span style="font-size:10.5px;font-weight:600;padding:2px 8px;border-radius:100px;background:var(--bg);color:var(--text-muted);border:1px solid var(--border);white-space:nowrap">${(c.statut||'').slice(0,20)}</span></td>
          </tr>`;}).join('')}
        ${filtered.length===0?'<tr><td colspan="8" style="text-align:center;padding:32px;color:var(--text-muted)">Aucun dossier trouvé</td></tr>':''}
        </tbody>
      </table>
      ${filtered.length>100?`<div style="padding:10px 16px;font-size:12px;color:var(--text-muted);border-top:1px solid var(--border)">${filtered.length-100} dossiers supplémentaires — affiner les filtres</div>`:''}
    </div>`;
}

function applyChantierFilters() {
  renderChantiersPage({
    numero:  document.getElementById('f_num')?.value.trim()||'',
    ref:     document.getElementById('f_ref')?.value.trim()||'',
    client:  document.getElementById('f_cli')?.value||'',
    statut:  document.getElementById('f_sta')?.value||'',
    livFrom: document.getElementById('f_livf')?.value||'',
    livTo:   document.getElementById('f_livt')?.value||'',
    finFrom: document.getElementById('f_finf')?.value||'',
    finTo:   document.getElementById('f_fint')?.value||'',
  });
}

function exportDossierPDF_id(id) {
  const c = CHANTIERS.find(x=>x.id===id);
  if (!c) return;
  _exportPDFChantier(c);
}
function exportDossierPDF() {
  const titleEl = document.getElementById('detailTitle');
  const match = titleEl ? titleEl.textContent.match(/#(\d+)/) : null;
  if (!match) { showToast('⚠ Aucun dossier ouvert', true); return; }
  const c = CHANTIERS.find(x=>x.id===parseInt(match[1]));
  if (!c) return;
  _exportPDFChantier(c);
}
function _exportPDFChantier(c) {
  const statDef = STATUTS_DEF[c.statut] || {};
  const win = window.open('', '_blank', 'width=900,height=700');
  win.document.write(`<!DOCTYPE html><html lang="fr"><head><meta charset="UTF-8"/><title>Dossier #${c.id}</title>
<style>
  @page{size:A4;margin:18mm 16mm;}*{box-sizing:border-box;margin:0;padding:0;}
  body{font-family:Arial,sans-serif;font-size:11px;color:#1a1d2e;line-height:1.4;}
  .header{display:flex;justify-content:space-between;align-items:flex-start;margin-bottom:16px;padding-bottom:12px;border-bottom:2px solid #2563eb;}
  .logo{font-size:18px;font-weight:800;color:#2563eb;}.logo-sub{font-size:10px;color:#6b7280;margin-top:2px;}
  .doc-title{text-align:right;}.doc-num{font-size:22px;font-weight:800;color:#1a1d2e;}
  .doc-date{font-size:10px;color:#6b7280;}
  .statut-badge{display:inline-block;padding:3px 10px;border-radius:100px;font-size:10px;font-weight:700;background:#f3f4f6;color:#6b7280;margin-top:4px;}
  .sec{margin-top:16px;}.sec-title{font-size:9px;font-weight:700;text-transform:uppercase;letter-spacing:.6px;color:#adb5c7;margin-bottom:8px;}
  .grid{display:grid;grid-template-columns:1fr 1fr;gap:8px;}
  .field{background:#f9fafb;border-radius:6px;padding:7px 10px;}
  .field-label{font-size:9px;font-weight:700;color:#6b7280;text-transform:uppercase;letter-spacing:.4px;margin-bottom:2px;}
  .field-val{font-size:12px;font-weight:600;color:#1a1d2e;}
  .urg{display:inline-block;padding:2px 8px;border-radius:100px;font-size:10px;font-weight:700;background:${{urgent:'#fee2e2',haute:'#fef3c7',normale:'#d1fae5'}[c.urgence]||'#f3f4f6'};color:${{urgent:'#dc2626',haute:'#d97706',normale:'#059669'}[c.urgence]||'#6b7280'};}
  .comment{background:#f9fafb;border-left:3px solid #2563eb;padding:8px 12px;border-radius:0 6px 6px 0;font-size:11px;color:#374151;margin-top:8px;}
  .fg{display:grid;grid-template-columns:repeat(4,1fr);gap:8px;}
  .fc{border:1px solid #e3e6f0;border-radius:6px;padding:8px;text-align:center;}
  .fv{font-size:14px;font-weight:800;color:#2563eb;}.fl{font-size:9px;color:#6b7280;margin-top:2px;}
  .footer{margin-top:20px;padding-top:10px;border-top:1px solid #e3e6f0;display:flex;justify-content:space-between;font-size:9px;color:#adb5c7;}
  @media print{body{-webkit-print-color-adjust:exact;print-color-adjust:exact;}}
</style></head><body>
  <div class="header">
    <div><div class="logo">SMF Métallerie</div><div class="logo-sub">Planning &amp; Production</div></div>
    <div class="doc-title"><div class="doc-num">Dossier #${c.id}</div><div class="doc-date">Édité le ${new Date().toLocaleDateString('fr-FR')}</div><div class="statut-badge">${c.statut||'—'}</div></div>
  </div>
  <div class="sec"><div class="sec-title">Informations générales</div>
    <div class="grid">
      <div class="field"><div class="field-label">Référence</div><div class="field-val">${c.reference||'—'}</div></div>
      <div class="field"><div class="field-label">Client</div><div class="field-val">${c.client||'—'}</div></div>
      <div class="field"><div class="field-label">Urgence</div><div class="field-val"><span class="urg">${{urgent:'🔴 Urgent',haute:'🟠 Haute',normale:'🟢 Normale'}[c.urgence]||'—'}</span></div></div>
      <div class="field"><div class="field-label">Date de commande</div><div class="field-val">${c.date_commande||'—'}</div></div>
      <div class="field"><div class="field-label">Descriptif</div><div class="field-val">${c.descriptif||'—'}</div></div>
      <div class="field"><div class="field-label">Traitement</div><div class="field-val">${c.traitement||'—'}</div></div>
      <div class="field"><div class="field-label">Coloris RAL</div><div class="field-val">${c.coloris_ral||'—'}</div></div>
      <div class="field"><div class="field-label">Nb colis</div><div class="field-val">${c.nb_colis||'—'}</div></div>
    </div>${c.commentaire?`<div class="comment">💬 ${c.commentaire}</div>`:''}
  </div>
  <div class="sec"><div class="sec-title">Planning</div>
    <div class="grid">
      <div class="field"><div class="field-label">Début fabrication</div><div class="field-val">${c.planifie_le||'Non planifié'}</div></div>
      <div class="field"><div class="field-label">Fin de production</div><div class="field-val">${c.fin_production||'—'}</div></div>
      <div class="field"><div class="field-label">Date de livraison</div><div class="field-val">${c.date_livraison||'—'}</div></div>
      <div class="field"><div class="field-label">Temps fabrication</div><div class="field-val">${c.temps_fabrication?c.temps_fabrication+'h':'—'}</div></div>
      <div class="field"><div class="field-label">Fabricant</div><div class="field-val">${c.fabrique_par||'—'}</div></div>
      <div class="field"><div class="field-label">Chargé d'affaire</div><div class="field-val">${c.charge_affaire||'—'}</div></div>
    </div>
  </div>
  <div class="sec"><div class="sec-title">Données financières</div>
    <div class="fg">
      <div class="fc"><div class="fv">${c.montant?c.montant+'€':'—'}</div><div class="fl">Montant HT</div></div>
      <div class="fc"><div class="fv">${c.cout_matiere?c.cout_matiere+'€':'—'}</div><div class="fl">Coût matière</div></div>
      <div class="fc"><div class="fv">${c.cout_traitement?c.cout_traitement+'€':'—'}</div><div class="fl">Coût traitement</div></div>
      <div class="fc"><div class="fv">${c.montant&&c.cout_matiere?(parseFloat(c.montant)-parseFloat(c.cout_matiere||0)-parseFloat(c.cout_traitement||0)-parseFloat(c.cout_logistique||0)).toFixed(0)+'€':'—'}</div><div class="fl">Marge est.</div></div>
    </div>
  </div>
  <div class="footer"><span>SMF Métallerie — Dossier #${c.id}</span><span>Généré le ${new Date().toLocaleString('fr-FR')} · Confidentiel</span></div>
  <script>window.onload=()=>{window.print();}<\/script>
</body></html>`);
  win.document.close();
}
// ==================== IA PANEL ====================
function openIAPlanningPanel() {
  document.getElementById('iaPanelOverlay').classList.add('open');
  document.getElementById('iaPanel').classList.add('open');
  buildIAPanelContent();
}
function closeIAPlanningPanel() {
  document.getElementById('iaPanelOverlay').classList.remove('open');
  document.getElementById('iaPanel').classList.remove('open');
}
function toggleIAPanel() {
  const body = document.getElementById('iaBody');
  const chev = document.getElementById('iaChevron');
  iaPanelSBOpen = !iaPanelSBOpen;
  body.classList.toggle('hidden', !iaPanelSBOpen);
  chev.style.transform = iaPanelSBOpen ? 'rotate(180deg)' : '';
  if (iaPanelSBOpen) { renderSBQueueList(); updateIABadge(); }
}
function switchIATab(tab, btn) {
  document.querySelectorAll('.ia-tab').forEach(b => b.classList.remove('active'));
  btn.classList.add('active');
  document.getElementById('tabContentQueue').classList.toggle('hidden', tab !== 'queue');
  document.getElementById('tabContentAvail').classList.toggle('hidden', tab !== 'available');
  if (tab === 'available') renderAvailableList();
}

function onIASearch() { renderSBQueueList(); }

function updateIABadge() {
  const count = CHANTIERS.filter(c => c.en_attente_planning).length;
  const allAvail = CHANTIERS.filter(c => {
    const def = STATUTS_DEF[c.statut];
    return !c.planifie_le && (def?.planifiable || c.statut==="A l'étude");
  }).length;
  document.getElementById('iaQueueBadge').textContent = count;
  const mobBadge = document.getElementById('mobIABadge');
  if (mobBadge) { mobBadge.textContent = allAvail; mobBadge.style.display = allAvail > 0 ? '' : 'none'; }
}

function updateIAQuickBtn() {
  const count = CHANTIERS.filter(c => {
    const def = STATUTS_DEF[c.statut];
    return !c.planifie_le && (def?.planifiable || c.statut==="A l'étude");
  }).length;
  const el = document.getElementById('iaQuickCount');
  if (el) el.textContent = count > 0 ? `${count} à planifier` : 'À planifier';
}

function renderSBQueueList() {
  const q = (document.getElementById('iaSearchInput')?.value||'').toLowerCase();
  const list = document.getElementById('sbQueueList');
  if (!list) return;
  const items = CHANTIERS.filter(c => {
    const def = STATUTS_DEF[c.statut];
    const planifiable = def?.planifiable || c.statut==="A l'étude";
    if (!planifiable || c.planifie_le) return false;
    if (q && !String(c.id).toLowerCase().includes(q) && !(c.reference||'').toLowerCase().includes(q) && !(c.date_commande||'').toLowerCase().includes(q)) return false;
    return true;
  });
  if (!items.length) { list.innerHTML = `<div class="sb-ia-empty">Aucun dossier à planifier</div>`; return; }
  list.innerHTML = items.map(c => {
    const urgIcon = c.urgence==='urgent'?'🔴':c.urgence==='haute'?'🟠':'🟢';
    const inQueue = c.en_attente_planning;
    return `<div class="sb-ia-item${inQueue?' sb-ia-item-queued':''}">
      <div class="sb-ia-item-left">
        <input type="checkbox" class="ia-item-check" ${inQueue?'checked':''} onchange="toggleIAItem(${c.id}, this.checked)" title="Sélectionner pour l'IA"/>
        <span class="ia-urg-icon">${urgIcon}</span>
      </div>
      <div class="sb-ia-item-center" onclick="openChantierDetailFromSearch(${c.id})">
        <div class="sb-ia-item-ref">#${c.id} ${(c.reference||'').length>22?(c.reference||'').slice(0,22)+'…':(c.reference||'')}</div>
        <div class="sb-ia-item-meta">${c.client||''} · ${c.date_livraison?'Liv: '+c.date_livraison:''}</div>
      </div>
      <button class="sb-ia-item-eclair${inQueue?' sb-ia-eclair-active':''}" onclick="toggleIAItem(${c.id}, ${!inQueue})" title="${inQueue?'Retirer de la file IA':'Ajouter à la file IA'}">⚡</button>
    </div>`;
  }).join('');
}

function toggleIAItem(id, checked) {
  const c = CHANTIERS.find(x => x.id === id);
  if (c) {
    c.en_attente_planning = checked;
    updateIABadge();
    renderSBQueueList();
    // Sync select all checkbox
    const allItems = CHANTIERS.filter(x => { const def=STATUTS_DEF[x.statut]; return (def?.planifiable||x.statut==="A l'étude")&&!x.planifie_le; });
    const allChecked = allItems.every(x => x.en_attente_planning);
    const saEl = document.getElementById('iaSelectAll');
    if (saEl) saEl.checked = allChecked;
  }
}
function toggleSelectAllIA(checked) {
  CHANTIERS.forEach(c => {
    const def = STATUTS_DEF[c.statut];
    if ((def?.planifiable || c.statut==="A l'étude") && !c.planifie_le) {
      c.en_attente_planning = checked;
    }
  });
  updateIABadge(); renderSBQueueList();
}
function panelToggleSelectAll(checked) {
  CHANTIERS.forEach(c => {
    const def = STATUTS_DEF[c.statut];
    if ((def?.planifiable || c.statut==="A l'étude") && !c.planifie_le) {
      c.en_attente_planning = checked;
    }
  });
  updateIABadge(); renderSBQueueList(); renderQueueList();
}

function buildIAPanelContent() {
  updateIABadge();
  renderQueueList();
  const avail = CHANTIERS.filter(c => {
    const def = STATUTS_DEF[c.statut];
    return (def?.planifiable || c.statut==="A l'étude") && !c.planifie_le;
  });
  document.getElementById('badgeAvail').textContent = avail.length;
  document.getElementById('badgeQueue').textContent = avail.filter(c=>c.en_attente_planning).length;
}

function renderQueueList() {
  const panel = document.getElementById('iaQueueListPanel');
  if (!panel) return;
  const items = CHANTIERS.filter(c => {
    const def = STATUTS_DEF[c.statut];
    return (def?.planifiable || c.statut==="A l'étude") && !c.planifie_le;
  });
  document.getElementById('badgeQueue').textContent = items.filter(c=>c.en_attente_planning).length;
  panel.innerHTML = items.map(c => {
    const urgIcon = c.urgence==='urgent'?'🔴':c.urgence==='haute'?'🟠':'🟢';
    const inQueue = c.en_attente_planning;
    const reqSkills = detectRequiredSkills(c);
    return `<div class="ia-dossier-item${inQueue?' ia-dossier-queued':''}">
      <div class="ia-dossier-left">
        <input type="checkbox" ${inQueue?'checked':''} onchange="toggleIAItem(${c.id}, this.checked); renderQueueList();" class="ia-panel-check"/>
        <button class="ia-eclair-btn${inQueue?' ia-eclair-active':''}" onclick="toggleIAItem(${c.id}, ${!inQueue}); renderQueueList();" title="${inQueue?'Retirer':'Ajouter'} à la sélection IA">⚡</button>
      </div>
      <div class="ia-dossier-info">
        <div class="ia-dossier-ref">${urgIcon} <span class="mono">#${c.id}</span> ${(c.reference||'').length>30?(c.reference||'').slice(0,30)+'…':(c.reference||'')}</div>
        <div class="ia-dossier-meta">
          <span>${c.client||''}</span>
          ${c.date_livraison?`<span class="ia-dossier-livraison">📦 ${c.date_livraison}</span>`:''}
          ${c.temps_fabrication?`<span class="ia-dossier-heures">⏱ ${c.temps_fabrication}h</span>`:''}
          ${reqSkills.length?`<span class="ia-dossier-skills">${reqSkills.join(', ')}</span>`:''}
          ${c.coloris_ral?`<span class="ia-dossier-ral">🎨 ${c.coloris_ral}</span>`:''}
        </div>
      </div>
    </div>`;
  }).join('') || `<div class="ia-intro"><p>Aucun dossier à planifier dans la file.</p></div>`;
}

function filterAvailList() { renderAvailableList(); }
function renderAvailableList() {
  const q = (document.getElementById('iaAvailSearch')?.value||'').toLowerCase();
  const panel = document.getElementById('iaAvailListPanel');
  if (!panel) return;
  const items = CHANTIERS.filter(c => {
    if (c.planifie_le) return false;
    if (q && !String(c.id).toLowerCase().includes(q) && !(c.reference||'').toLowerCase().includes(q) && !(c.date_commande||'').toLowerCase().includes(q)) return false;
    return true;
  });
  document.getElementById('badgeAvail').textContent = items.length;
  panel.innerHTML = items.map(c => {
    const urgIcon = c.urgence==='urgent'?'🔴':c.urgence==='haute'?'🟠':'🟢';
    const statDef = STATUTS_DEF[c.statut];
    return `<div class="ia-dossier-item">
      <div class="ia-dossier-left">
        <button class="ia-eclair-btn${c.en_attente_planning?' ia-eclair-active':''}" onclick="toggleIAItem(${c.id}, ${!c.en_attente_planning}); renderAvailableList(); renderQueueList();" title="Ajouter/Retirer de la file IA">⚡</button>
      </div>
      <div class="ia-dossier-info">
        <div class="ia-dossier-ref">${urgIcon} <span class="mono">#${c.id}</span> ${(c.reference||'').length>32?(c.reference||'').slice(0,32)+'…':(c.reference||'')}</div>
        <div class="ia-dossier-meta">
          <span>${c.client||''}</span>
          <span class="ia-statut-badge" style="background:${statDef?.bg||'#f3f4f6'};color:${statDef?.color||'#6b7280'}">${c.statut}</span>
          ${c.date_commande?`<span>Cde: ${c.date_commande}</span>`:''}
        </div>
      </div>
    </div>`;
  }).join('') || `<div class="ia-intro"><p>Aucun dossier trouvé.</p></div>`;
}

// ==================== IA PLANNING ENGINE ====================
function runIAPlanning() {
  const btn = document.getElementById('btnRunIA');
  if (btn) { btn.innerHTML='<span class="ia-loading">⏳</span> Calcul en cours…'; btn.disabled=true; }

  // Clear previous IA events
  if (iaEventIds.size > 0) {
    PLANNING_EVENTS = PLANNING_EVENTS.filter(ev => !iaEventIds.has(ev.id));
    CHANTIERS.forEach(c => {
      if (c._iaScheduled) { c.planifie_le=''; c.fin_production=''; c.statut="A l'étude"; c.fabrique_par='Aucun'; delete c._iaScheduled; }
    });
    iaEventIds.clear();
  }

  const queueIds = new Set(CHANTIERS.filter(c => c.en_attente_planning).map(c => c.id));
  const toSchedule = CHANTIERS.filter(c => {
    const def = STATUTS_DEF[c.statut];
    const planifiable = def ? def.planifiable : c.statut==="A l'étude";
    return !c.planifie_le && planifiable && (queueIds.size===0 || queueIds.has(c.id));
  });

  if (!toSchedule.length) {
    document.getElementById('iaSuggestions').innerHTML = `<div class="ia-intro"><div class="ia-intro-icon">✓</div><p>Tous les chantiers sont déjà planifiés ou aucun n'est sélectionné.</p><div class="ia-actions-row"><button class="btn-ia-clear" onclick="clearIAPlanning()">🗑 Effacer planning IA</button></div></div>`;
    if (btn) { btn.innerHTML='⚡ Générer le planning'; btn.disabled=false; }
    return;
  }

  const START_DATE = new Date(2026, 4, 12); // Lundi 12 mai 2026
  const DAILY_H_NORMAL = 7.8;
  const DAILY_H_FRIDAY = 7.3;

  // Init cursors
  const collabCursors = {};
  COLLABORATEURS.forEach(c => {
    const d = new Date(START_DATE);
    advanceToWorkday(d);
    collabCursors[c.id] = d;
  });

  // Account for existing non-IA events
  PLANNING_EVENTS.forEach(ev => {
    if (!ev.collaborateur_id || iaEventIds.has(ev.id)) return;
    const cursor = collabCursors[ev.collaborateur_id];
    if (!cursor) return;
    const endDate = new Date(ev.date_end);
    if (endDate >= cursor) {
      const next = new Date(endDate);
      next.setDate(next.getDate()+1);
      advanceToWorkday(next);
      collabCursors[ev.collaborateur_id] = next;
    }
  });

  // RAL grouping for batch optimization
  const ralGroups = {};
  toSchedule.forEach(c => {
    const ral = (c.coloris_ral||'').trim().toUpperCase();
    if (ral) { if (!ralGroups[ral]) ralGroups[ral]=[]; ralGroups[ral].push(c.id); }
  });
  toSchedule.forEach(c => {
    const ral = (c.coloris_ral||'').trim().toUpperCase();
    c._ralGroupSize = ral ? (ralGroups[ral]?.length||1) : 0;
    c._ral = ral;
  });

  // Sort: 1. Urgence  2. Compétences disponibles (pénalise si aucun collab compétent)
  //       3. Date de livraison  4. Charge équilibrée (durée croissante pour lisser)
  const urgOrder = { urgent:0, haute:1, normale:2 };

  // Pré-calculer score compétences : 0 = collab dédié disponible, 1 = compétence partielle, 2 = aucune compétence
  function skillScore(c) {
    const skills = detectRequiredSkills(c);
    if (!skills.length) return 0;
    const perfect = COLLABORATEURS.filter(col => skills.every(s => col.skills.includes(s)));
    if (perfect.length) return 0;
    const partial = COLLABORATEURS.filter(col => skills.some(s => col.skills.includes(s)));
    if (partial.length) return 1;
    return 2;
  }

  const sorted = [...toSchedule].sort((a, b) => {
    // 1. Urgence
    const uDiff = (urgOrder[a.urgence]??2) - (urgOrder[b.urgence]??2);
    if (uDiff !== 0) return uDiff;
    // 2. Compétences disponibles (traiter en premier ceux avec collab compétent disponible)
    const sDiff = skillScore(a) - skillScore(b);
    if (sDiff !== 0) return sDiff;
    // 3. Date de livraison
    const da = a.date_livraison ? new Date(a.date_livraison) : new Date(9999,0,1);
    const db = b.date_livraison ? new Date(b.date_livraison) : new Date(9999,0,1);
    const dateDiff = da - db;
    if (dateDiff !== 0) return dateDiff;
    // 4. Charge équilibrée : durée croissante pour alterner courts/longs
    return (parseFloat(a.temps_fabrication)||0) - (parseFloat(b.temps_fabrication)||0);
  });

  const results = [];

  sorted.forEach(chantier => {
    const heures    = parseFloat(chantier.temps_fabrication) || 8;
    const reqSkills = detectRequiredSkills(chantier);

    // Priority: preferred collab
    let bestCollab = null;
    if (chantier.collaborateur_id_prefere) {
      const pref = COLLABORATEURS.find(c => c.id === chantier.collaborateur_id_prefere);
      if (pref && (reqSkills.length===0 || reqSkills.some(s => pref.skills.includes(s)))) bestCollab = pref;
    }

    // Otherwise: best eligible by skills (complet d'abord) + charge la plus légère
    if (!bestCollab) {
      // Préférer ceux qui ont TOUTES les compétences requises
      let eligible = COLLABORATEURS.filter(c => reqSkills.length===0 || reqSkills.every(s => c.skills.includes(s)));
      // Sinon au moins une compétence
      if (!eligible.length) eligible = COLLABORATEURS.filter(c => reqSkills.some(s => c.skills.includes(s)));
      // Fallback serrurerie puis premier de la liste
      if (!eligible.length) eligible = COLLABORATEURS.filter(c => c.skills.includes('Serrurerie'));
      if (!eligible.length) eligible = [COLLABORATEURS[0]];
      // Choisir celui dont le curseur est le plus tôt (charge la plus légère)
      bestCollab = eligible[0];
      eligible.forEach(c => { if (collabCursors[c.id] < collabCursors[bestCollab.id]) bestCollab = c; });
    }

    const workedDays = [];
    let cur = new Date(collabCursors[bestCollab.id]);
    advanceToWorkday(cur);
    let remainH = heures;

    while (remainH > 0) {
      if (!isWorkday(cur)) { cur=new Date(cur); cur.setDate(cur.getDate()+1); continue; }
      const dow  = cur.getDay();
      const dayH = dow===5 ? DAILY_H_FRIDAY : DAILY_H_NORMAL;
      remainH -= Math.min(remainH, dayH);
      workedDays.push(new Date(cur));
      cur = new Date(cur); cur.setDate(cur.getDate()+1);
    }

    if (!workedDays.length) { const safe=new Date(collabCursors[bestCollab.id]); advanceToWorkday(safe); workedDays.push(safe); }

    const dateStart = workedDays[0];
    const dateEnd   = workedDays[workedDays.length-1];
    const evStart   = dateToStr(dateStart);
    const evEnd     = dateToStr(dateEnd);
    const newEvId   = 'ia'+nextEvId++;
    const blocks    = buildWorkdayBlocks(workedDays);

    blocks.forEach((block, bi) => {
      const bid = bi===0 ? newEvId : 'ia'+nextEvId++;
      PLANNING_EVENTS.push({
        id:bid, chantier_id:chantier.id, title:chantier.reference,
        client:chantier.client, collaborateur_id:bestCollab.id,
        date_start:dateToStr(block[0]), date_end:dateToStr(block[block.length-1]),
        heure_start:'07:00', heure_end:'15:30',
        color:bestCollab.color, type:'chantier'
      });
      iaEventIds.add(bid);
    });

    const nextCursor = new Date(dateEnd);
    nextCursor.setDate(nextCursor.getDate()+1);
    advanceToWorkday(nextCursor);
    collabCursors[bestCollab.id] = nextCursor;

    chantier.planifie_le    = evStart;
    chantier.fin_production = evEnd;
    chantier.statut         = 'Planifié';
    chantier.fabrique_par   = bestCollab.nom;
    chantier._iaScheduled   = true;

    results.push({ chantier, collab:bestCollab, evId:newEvId, evStart, evEnd, heures, reqSkills });
  });

  iaGenerated = true;
  iaLastResults = results;
  renderView();
  renderIAResults(results);
  updateIABadge(); renderSBQueueList();
  if (btn) { btn.innerHTML='<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/></svg> Regénérer'; btn.disabled=false; }
}

function renderIAResults(results) {
  const collabOpts = id => COLLABORATEURS.map(c =>
    `<option value="${c.id}"${c.id===id?' selected':''}>${c.nom}</option>`
  ).join('');

  const rows = results.map((r, i) => {
    const ev = PLANNING_EVENTS.find(e => e.id===r.evId);
    const curCollabId = ev ? ev.collaborateur_id : r.collab.id;
    const curCollab   = COLLABORATEURS.find(c => c.id===curCollabId) || r.collab;
    const skillOk = r.reqSkills.length===0 || r.reqSkills.some(s => curCollab.skills.includes(s));
    const urg = r.chantier.urgence==='urgent'?'🔴':r.chantier.urgence==='haute'?'🟠':'🟢';
    return `<div class="ia-table-row" id="ia-row-${i}">
      <span class="ia-row-urg">${urg}</span>
      <span class="ia-row-ref mono">#${r.chantier.id} <span title="${r.chantier.reference}">${r.chantier.reference.length>20?r.chantier.reference.slice(0,20)+'…':r.chantier.reference}</span></span>
      <span class="ia-row-collab-sel">
        <span class="collab-dot-inline" id="ia-dot-${i}" style="background:${curCollab.color}"></span>
        <select class="ia-collab-select" data-ev-id="${r.evId}" data-row="${i}" onchange="changeIACollab(this,${i})">
          ${collabOpts(curCollabId)}
        </select>
      </span>
      <span class="ia-dates">${formatDateShort(r.evStart)} → ${formatDateShort(r.evEnd)}</span>
      <span class="ia-h-badge">${r.heures}h</span>
      <span class="${skillOk?'skill-ok':'skill-warn'}" id="ia-skill-${i}" title="${r.reqSkills.join(', ')||'—'}">${skillOk?'✓':'⚠'}</span>
    </div>`;
  }).join('');

  document.getElementById('iaSuggestions').innerHTML = `
    <div class="ia-results-header">
      <span class="ia-results-count">${results.length} dossier${results.length>1?'s':''} planifié${results.length>1?'s':''}</span>
      <div class="ia-top-actions">
        <button class="btn-ia-clear" onclick="clearIAPlanning()">🗑 Effacer IA</button>
        <button class="btn-ia-clear-all" onclick="clearAllPlanning()">🗑 Tout effacer</button>
      </div>
    </div>
    <div class="ia-results-table">
      <div class="ia-table-head">
        <span></span><span>Dossier</span><span>Collaborateur</span><span>Période</span><span>Durée</span><span>OK</span>
      </div>
      <div class="ia-table-rows-scroll">${rows}</div>
    </div>
    <div class="ia-validate-bar">
      <p class="ia-validate-note">📋 Ajustez les collaborateurs si besoin, puis validez.</p>
      <div class="ia-validate-btns">
        <button class="btn-ia-cancel-plan" onclick="clearIAPlanning()">✕ Annuler</button>
        <button class="btn-ia-validate" onclick="validateIAPlanning()">✓ Valider le planning IA</button>
      </div>
    </div>`;
}

function changeIACollab(select, rowIdx) {
  const evId        = select.dataset.evId;
  const newCollabId = parseInt(select.value);
  const collab      = COLLABORATEURS.find(c => c.id===newCollabId);
  if (!collab) return;
  const primaryEv  = PLANNING_EVENTS.find(e => e.id===evId);
  const chantierId = primaryEv ? primaryEv.chantier_id : null;
  PLANNING_EVENTS.forEach(ev => {
    if (!iaEventIds.has(ev.id)) return;
    if (chantierId && ev.chantier_id !== chantierId) return;
    if (!chantierId && ev.id !== evId) return;
    ev.collaborateur_id = newCollabId;
    ev.color = collab.color;
  });
  const dot = document.getElementById('ia-dot-'+rowIdx);
  if (dot) dot.style.background = collab.color;
  if (iaLastResults && iaLastResults[rowIdx]) {
    const r = iaLastResults[rowIdx];
    const skillOk = r.reqSkills.length===0 || r.reqSkills.some(s => collab.skills.includes(s));
    const skillEl = document.getElementById('ia-skill-'+rowIdx);
    if (skillEl) { skillEl.className=skillOk?'skill-ok':'skill-warn'; skillEl.textContent=skillOk?'✓':'⚠'; }
  }
  renderView();
}

function validateIAPlanning() {
  if (!iaLastResults) return;
  const usedCollabIds = new Set();
  iaLastResults.forEach(r => {
    const ev = PLANNING_EVENTS.find(e => e.id===r.evId);
    if (ev && ev.collaborateur_id) usedCollabIds.add(ev.collaborateur_id);
  });
  usedCollabIds.forEach(id => checkedCollabs.add(id));
  syncCollabCheckboxes();
  document.getElementById('iaSuggestions').innerHTML = `
    <div class="ia-validated-msg">
      <div class="ia-validated-icon">✅</div>
      <span>Planning validé — ${iaLastResults.length} dossier${iaLastResults.length>1?'s':''} planifié${iaLastResults.length>1?'s':''}</span>
      <div class="ia-actions-row" style="margin-top:12px">
        <button class="btn-ia-run" onclick="runIAPlanning()">⚡ Regénérer</button>
        <button class="btn-ia-clear" onclick="clearIAPlanning()">🗑 Effacer IA</button>
      </div>
    </div>`;
  renderView();
  showToast(`✅ Planning IA validé — ${iaLastResults.length} dossier${iaLastResults.length>1?'s':''} planifié${iaLastResults.length>1?'s':''}`);
}

function detectRequiredSkills(chantier) {
  const desc = ((chantier.descriptif||'') + ' ' + (chantier.reference||'')).toLowerCase();
  for (const [key, val] of Object.entries(TEMPS_FABRICATION)) {
    const kw = key.toLowerCase().split(' ')[0];
    if (desc.includes(kw)) return val.skills;
  }
  return ['Serrurerie'];
}
function formatDateShort(ds) {
  if (!ds) return '—';
  const d = new Date(ds);
  return `${d.getDate()} ${['jan','fév','mar','avr','mai','jun','juil','aoû','sep','oct','nov','déc'][d.getMonth()]}`;
}

// ==================== UTILS ====================
function setPeriodLabel(t) {
  const y = currentDate.getFullYear(), m = currentDate.getMonth(), d = currentDate.getDate();
  const months = ['Janvier','Février','Mars','Avril','Mai','Juin','Juillet','Août','Septembre','Octobre','Novembre','Décembre'];
  let title = '';
  if (t==='jour') {
    const dow = ['Dimanche','Lundi','Mardi','Mercredi','Jeudi','Vendredi','Samedi'][currentDate.getDay()];
    title = `${dow} ${d} ${months[m]} ${y}`;
  } else if (t==='semaine') {
    const mon = getMonday(currentDate);
    const sun = new Date(mon); sun.setDate(mon.getDate()+6);
    title = `Sem. du ${mon.getDate()} ${months[mon.getMonth()]} au ${sun.getDate()} ${months[sun.getMonth()]} ${y}`;
  } else if (t==='mois') {
    title = `${months[m]} ${y}`;
  } else {
    title = String(y);
  }
  document.getElementById('calTitle').textContent = title;
  miniCalDate = new Date(currentDate);
  renderMiniCal();
}

function range(a, b) { const r=[]; for(let i=a;i<b;i++) r.push(i); return r; }
function pad(n) { return n<10?'0'+n:String(n); }
function dateToStr(d) { return `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`; }
function isSameDay(a, b) { return a.getDate()===b.getDate()&&a.getMonth()===b.getMonth()&&a.getFullYear()===b.getFullYear(); }
function timeToMin(t) { const [h,m]=t.split(':').map(Number); return h*60+m; }
function getMonday(d) { const day=d.getDay(); return new Date(d.getFullYear(),d.getMonth(),d.getDate()-day+(day===0?-6:1)); }

function showToast(msg, warn=false) {
  const t = document.getElementById('toast');
  t.textContent = msg;
  t.className = 'toast' + (warn ? ' toast-error' : ' toast-success') + ' show';
  clearTimeout(t._to);
  t._to = setTimeout(() => t.classList.remove('show'), 3500);
}

// Identité à compléter et à valider avant publication. Valeurs affichées dans les pieds de page et mentions légales.
const IDENTITE = Object.freeze({rsac: 'en cours d’immatriculation', email: '[À compléter]', carte: 'CPI 8401 2017 000 023 147'});
document.querySelectorAll('[data-identity]').forEach(el => {el.textContent = IDENTITE[el.dataset.identity] || '';});

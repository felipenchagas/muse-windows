// Self-contained: serialized into the isolated world of the Muse view.
// With no expected key this is strictly a read-only inspection.
function inspectShareTarget(expectedKey = null) {
  // Muse wraps interpolated text with Unicode bidi isolates (U+2068/U+2069).
  const normalize = s => (s || '').normalize('NFC')
    .replace(/[\u061c\u200b\u200e\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g, '')
    .replace(/\s+/g, ' ').trim();
  const text = el => normalize(el.innerText || el.getAttribute('aria-label'));
  const cardSelector = '[data-hatch-single-approval="true"][data-hatch-approval-surface="chat"],[data-testid="hatch-inline-approval-card"]';
  const primarySelector = 'button[data-hatch-approval-primary-action="true"]';
  const diagnostics = { cards: 0, candidates: 0, blocked: '' };
  const matches = [];
  const visible = el => el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) &&
    !el.closest('[inert],[aria-hidden="true"]') && el.getClientRects().length > 0;
  for (const card of document.querySelectorAll(cardSelector)) {
    if (!visible(card)) continue;
    diagnostics.cards++;
    const actions = [...card.querySelectorAll(primarySelector)].filter(visible);
    if (actions.length !== 1) { diagnostics.blocked = 'primary'; continue; }
    const button = actions[0], label = text(button);
    if (!['Compartilhar', 'Compartilhar reel', 'Share', 'Share reel'].includes(label)) continue;
    diagnostics.candidates++;
    const content = text(card);
    const reel = label.endsWith(' reel');
    const title = reel
      ? /^(?:Permitir que (?:o )?Muse compartil[^?]{0,130}reel[^?]{0,130}Instagram|Allow Muse to share [^?]{0,130}reel[^?]{0,130}Instagram)\s*\?/i
      : /^(?:Permitir que (?:o )?Muse compartil|Allow Muse to share )/i;
    if (!title.test(content)) { diagnostics.blocked = 'title'; continue; }
    const cancel = reel ? /^(?:Não postar|Don't post|Don’t post|Do not post|Don't share|Don’t share)$/i
      : /^(?:Não compartilhar|Não partilhar|Não postar|Don.t share|Do not share)$/i;
    if (![...card.querySelectorAll('button')].some(b => b !== button && visible(b) && cancel.test(text(b)))) {
      diagnostics.blocked = 'cancel'; continue;
    }
    if (button.matches(':disabled') || button.closest('[aria-disabled="true"],[aria-busy="true"]')) {
      diagnostics.blocked = 'disabled'; continue;
    }
    const r = button.getBoundingClientRect(), x = r.left+r.width/2, y = r.top+r.height/2;
    if (!button.contains(document.elementFromPoint(x,y))) { diagnostics.blocked = 'covered'; continue; }
    // Only return a fingerprint. Never put captions, account names or URLs in logs.
    let hash = 2166136261;
    for (let i=0; i<content.length; i++) hash = Math.imul(hash ^ content.charCodeAt(i), 16777619);
    matches.push({ button, label, key: String(hash >>> 0) });
  }
  if (matches.length !== 1) {
    if (matches.length > 1) diagnostics.blocked = 'ambiguous';
    return { found: false, diagnostics };
  }
  const {button,label,key} = matches[0];
  const result = { found: true, label, key, diagnostics };
  if (expectedKey !== null && key === expectedKey && location.origin === 'https://muse.ai' &&
      globalThis.museShareControl?.enabled === true && globalThis.museShareControl.input.isConnected &&
      globalThis.museShareControl.input.getAttribute('aria-checked') === 'true') {
    button.click();
    result.clicked = true;
  }
  return result;
}
module.exports = { inspectShareTarget };

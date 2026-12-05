// UI navigation policy; server authentication remains authoritative.
export function isAdministrator(session){return !!session?.authenticated&&session.role==='admin';}
export function canNavigate(session,page){return isAdministrator(session)?page==='database':page!=='database';}
export function workspacePage(session,page){return isAdministrator(session)?'database':page==='database'?'overview':page;}

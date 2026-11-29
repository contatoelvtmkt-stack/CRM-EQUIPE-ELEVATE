<?php
// Hostinger: prévia (Open Graph) dos links de aprovação e de relatório para WhatsApp/Instagram/etc.
// Só é chamada para robôs de prévia (ver .htaccess). Pessoas abrem a página normal.
// Faz o mesmo que api/og.js fazia na Vercel.
const SUPABASE_URL = 'https://yzpxyiisadexrwplcljp.supabase.co';
const SUPABASE_KEY = 'sb_publishable_KdUF5mwUOCO0H1sSbPRo4Q_e3zs4SMB';

function esc($s) { return htmlspecialchars((string)$s, ENT_QUOTES, 'UTF-8'); }
function rpc($fn, $token) {
  $ctx = stream_context_create(['http' => [
    'method' => 'POST', 'timeout' => 6, 'ignore_errors' => true,
    'header' => "apikey: " . SUPABASE_KEY . "\r\nAuthorization: Bearer " . SUPABASE_KEY . "\r\nContent-Type: application/json\r\n",
    'content' => json_encode(['p_token' => $token])
  ]]);
  $r = @file_get_contents(SUPABASE_URL . "/rest/v1/rpc/$fn", false, $ctx);
  return $r ? json_decode($r, true) : null;
}

$token = substr(preg_replace('/[^a-f0-9]/i', '', $_GET['t'] ?? ''), 0, 80);
$isReport = ($_GET['kind'] ?? '') === 'relatorio';
$host = 'https://' . ($_SERVER['HTTP_HOST'] ?? '');
$base = rtrim(dirname($_SERVER['SCRIPT_NAME'] ?? '/'), '/');
$pageUrl = $host . $base . '/' . ($isReport ? 'relatorio' : 'aprovacao') . '.html?t=' . $token;
$title = 'Aprovação de conteúdo';
$desc = 'Veja o conteúdo preparado pela Elevate e responda em um toque.';
$image = $host . $base . '/assets/img/og-elevate.jpg';

if ($isReport) {
  $title = 'Relatório de resultados';
  $desc = 'Veja os resultados do mês e conte o que achou.';
  $d = rpc('get_report_share', $token);
  if (!empty($d['data']['client'])) {
    $title = 'Relatório de resultados · ' . $d['data']['client']['name'];
    if (!empty($d['data']['client']['logo_url'])) $image = $d['data']['client']['logo_url'];
  }
} else {
  $d = rpc('get_approval', $token);
  if (!empty($d['title'])) {
    $title = 'Aprovação de conteúdo · ' . ($d['client']['name'] ?? 'Elevate');
    $desc = ($d['state'] ?? '') === 'aberto' ? $d['title'] . '. Toque para ver e aprovar.' : $d['title'];
    $img = null;
    foreach (($d['files'] ?? []) as $f) {
      if (($f['kind'] ?? '') === 'file' && preg_match('/\.(jpe?g|png|webp|gif)$/i', $f['name'] ?? ($f['path'] ?? ''))) { $img = $f; break; }
    }
    if ($img) $image = SUPABASE_URL . '/storage/v1/object/public/anexos/' . implode('/', array_map('rawurlencode', explode('/', $img['path'])));
    elseif (!empty($d['client']['logo_url'])) $image = $d['client']['logo_url'];
  }
}

header('Content-Type: text/html; charset=utf-8');
header('Cache-Control: public, max-age=300');
header('X-Robots-Tag: noindex');
?><!doctype html><html lang="pt-BR"><head><meta charset="utf-8">
<title><?= esc($title) ?></title>
<meta name="description" content="<?= esc($desc) ?>">
<meta property="og:type" content="website">
<meta property="og:url" content="<?= esc($pageUrl) ?>">
<meta property="og:title" content="<?= esc($title) ?>">
<meta property="og:description" content="<?= esc($desc) ?>">
<meta property="og:image" content="<?= esc($image) ?>">
<meta name="twitter:card" content="summary_large_image">
<meta http-equiv="refresh" content="0; url=<?= esc($pageUrl) ?>">
</head><body><a href="<?= esc($pageUrl) ?>"><?= esc($title) ?></a></body></html>

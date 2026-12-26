<?php
/**
 * Démarre FUNZONE à la demande quand nginx reçoit une requête alors que Node
 * ne tourne pas encore (conteneur LumenWEB qui vient de redémarrer, crash...).
 * Appelé uniquement par nginx : error_page 502 503 504 = @funzone_boot.
 */
declare(strict_types=1);

set_time_limit(25);

function funzone_up(): bool
{
    $fp = @fsockopen('127.0.0.1', 3001, $errno, $errstr, 0.3);
    if ($fp === false) {
        return false;
    }
    fclose($fp);
    return true;
}

function funzone_wait_until_up(): bool
{
    for ($i = 0; $i < 40; $i++) {
        if (funzone_up()) {
            return true;
        }
        usleep(150000);
    }
    return funzone_up();
}

$uri = $_SERVER['REQUEST_URI'] ?? '/';
// Chemin local uniquement : refuser « //exemple.fr » et « /\exemple.fr »
// (redirection ouverte), ainsi que les caractères de contrôle.
if (
    !is_string($uri)
    || $uri === ''
    || $uri[0] !== '/'
    || (isset($uri[1]) && ($uri[1] === '/' || $uri[1] === '\\'))
    || preg_match('/[\x00-\x1f\x7f]/', $uri) === 1
) {
    $uri = '/';
}

if (!funzone_up()) {
    $lock = @fopen('/tmp/funzone-boot.lock', 'c');
    if ($lock !== false && flock($lock, LOCK_EX | LOCK_NB)) {
        @exec('HOME=/home/container PATH=/usr/local/lumenweb/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin setsid nohup bash /home/container/funzone/deploy/lumenweb/launcher.sh </dev/null >/dev/null 2>&1 &');
        funzone_wait_until_up();
        flock($lock, LOCK_UN);
        fclose($lock);
    } else {
        if ($lock !== false) {
            fclose($lock);
        }
        // Un autre démarrage est déjà en cours : attendre qu'il aboutisse.
        funzone_wait_until_up();
    }
}

header('Cache-Control: no-store');
if (funzone_up()) {
    // 307 conserve la méthode et le corps (utile pour une requête POST rejouée).
    header('Location: ' . $uri, true, 307);
    exit;
}

http_response_code(503);
header('Retry-After: 3');
header('Content-Type: text/html; charset=utf-8');
?>
<!doctype html>
<html lang="fr">
<head>
  <meta charset="utf-8">
  <meta http-equiv="refresh" content="3">
  <title>FunZone — démarrage</title>
</head>
<body>
  <p>FunZone démarre… La page se recharge automatiquement.</p>
  <p><a href="<?php echo htmlspecialchars($uri, ENT_QUOTES, 'UTF-8'); ?>">Réessayer</a></p>
</body>
</html>

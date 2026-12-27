// Adresse des PCs im Heimnetz. Nur private IPv4-Bereiche (RFC 1918), nie eine oeffentliche Adresse.
import { networkInterfaces } from 'node:os';

const RANGES = [/^192\.168\./, /^10\./, /^172\.(1[6-9]|2\d|3[01])\./];
const rank = (address) => RANGES.findIndex((range) => range.test(address));

// Netze, die es nur im PC gibt oder die woandershin fuehren: WSL, Hyper-V, virtuelle Maschinen, Docker, VPN.
const VIRTUAL = /vethernet|wsl|hyper-v|virtualbox|vmware|vmnet|docker|^br-|^veth|virbr|vpn|^tap|^tun|^utun|wireguard|^wg\d|nordlynx|tailscale|zerotier|hamachi/i;

// Liefert [{ name, address, virtual }], die wahrscheinlichste Heimnetz-Adresse zuerst.
export function privateAddresses(interfaces = networkInterfaces()) {
  return Object.entries(interfaces)
    .flatMap(([name, entries]) => entries.map((entry) => ({ ...entry, name })))
    .filter((entry) => entry.family === 'IPv4' && !entry.internal && rank(entry.address) >= 0)
    .map(({ name, address, netmask }) => ({ name, address, virtual: VIRTUAL.test(name) || netmask === '255.255.255.255' }))
    .sort((a, b) => a.virtual - b.virtual || rank(a.address) - rank(b.address));
}

// wanted: vom Nutzer gewaehlte Adresse. Liefert { address, others }.
export function chooseAddress(found, wanted = '') {
  const list = found.map(({ name, address }) => `  ${address}  (${name})`).join('\n');
  if (wanted) {
    if (!found.some((f) => f.address === wanted)) {
      throw new Error(`${wanted} ist keine private Adresse dieses PCs.${list ? ` Möglich sind:\n${list}` : ''}`);
    }
    return { address: wanted, others: [] };
  }
  const [first, ...rest] = found.filter((f) => !f.virtual);
  if (first) return { address: first.address, others: rest };
  if (!found.length) throw new Error('Keine Adresse im Heimnetz gefunden. Ist der PC mit dem WLAN oder Router verbunden?');
  throw new Error(`Es gibt nur Adressen, die nach einem virtuellen Netz oder VPN aussehen. Wähle selbst eine mit --heimnetz=<Adresse>:\n${list}`);
}

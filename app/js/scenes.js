// Ueberlebens-Spiel: die Szenen als reine Daten. Regeln und Anfrage stehen in scene.js.
// actions: was die Figur tun kann. text und icon stehen im Spiel, hint nur in der Anweisung an das Modell.
// needs: die Beduerfnisse in fester Reihenfolge. task sieht der Lerner, says sagt die Figur davor.
// check geht an die Satzpruefung: knapp und ohne Geschichte, sonst beanstandet sie, dass die Geschichte im Satz fehlt.
// view: Figur und Texte der Oberflaeche. counter: an der Theke statt am Tisch.
// many: Text ab zwei Stueck, {n} ist die Zahl. weigh: wird in Gramm abgewogen, text gilt ohne genannte Menge.
// amount: diese Menge muss der Lerner sagen. amounts: Hinweis an das Modell, wie es Mengen meldet. Ohne amounts fragt die Szene keine ab.

const table = {
  id: 'esstisch',
  title: 'Am Esstisch',
  view: {
    face: '👵', who: 'Vovó', loading: 'Vovó deckt den Tisch…', listening: 'Vovó hört zu…', arrived: 'Bei Vovó kam an',
    lastHeart: 'Das war zu viel: Du kippst vom Stuhl. Vovó fächelt dir Luft zu.',
    won: 'Alle satt und zufrieden', lost: 'Vom Stuhl gekippt', rescue: 'Vovó fächelt dir Luft zu, gleich geht es wieder.',
  },
  role: {
    intro: 'eine brasilianische Oma, die nur brasilianisches Portugiesisch versteht. Ein Gast sitzt an ihrem Esstisch und lernt die Sprache.',
    name: 'Oma', key: 'oma', guest: 'Gast', guestObject: 'den Gast', guestOf: 'des Gastes', place: 'an einem Esstisch',
  },
  actions: {
    wasser: { text: 'Vovó bringt Wasser.', icon: '💧', hint: 'bringt Wasser, auch wenn er nur sagt, dass er Durst hat' },
    leeres_glas: { text: 'Vovó bringt ein leeres Glas.', icon: '🫙', hint: 'bringt ein leeres Glas, wenn er nur ein Glas nennt, aber kein Getränk' },
    kaffee: { text: 'Vovó bringt heißen Kaffee.', icon: '☕', hint: 'bringt Kaffee' },
    saft: { text: 'Vovó bringt Saft.', icon: '🧃', hint: 'bringt Saft' },
    gabel: { text: 'Vovó bringt eine Gabel.', icon: '🍴', hint: 'bringt eine Gabel, auch wenn er nur sagt, dass ihm eine fehlt' },
    messer: { text: 'Vovó bringt ein Messer.', icon: '🔪', hint: 'bringt ein Messer' },
    loeffel: { text: 'Vovó bringt einen Löffel.', icon: '🥄', hint: 'bringt einen Löffel' },
    serviette: { text: 'Vovó bringt eine Serviette.', icon: '🧻', hint: 'bringt eine Serviette' },
    salz: { text: 'Vovó reicht das Salz.', icon: '🧂', hint: 'reicht das Salz' },
    zucker: { text: 'Vovó reicht den Zucker.', icon: '🍬', hint: 'reicht den Zucker' },
    brot: { text: 'Vovó bringt Brot.', icon: '🍞', hint: 'bringt Brot' },
    fleisch: { text: 'Vovó legt dir noch ein Stück Fleisch auf.', icon: '🍖', hint: 'legt Fleisch nach' },
    nachschlag: { text: 'Vovó füllt deinen Teller bis zum Rand.', icon: '🍲', hint: 'füllt den Teller, wenn er mehr Essen möchte oder Hunger hat, ohne ein bestimmtes Essen zu nennen' },
    aufhoeren: { text: 'Vovó lässt dich in Ruhe satt sein.', icon: '😌', hint: 'gibt kein Essen mehr, wenn er satt ist oder nichts mehr möchte' },
    bad: { text: 'Vovó zeigt dir das Bad.', icon: '🚽', hint: 'zeigt die Toilette' },
    handtuch: { text: 'Vovó gibt dir ein Handtuch zum Duschen.', icon: '🚿', hint: 'gibt ein Handtuch, wenn er duschen oder baden möchte' },
    schlafzimmer: { text: 'Vovó zeigt dir das Schlafzimmer.', icon: '🛏️', hint: 'zeigt das Schlafzimmer, wenn er danach fragt oder schlafen möchte' },
    plaudern: { text: 'Vovó lächelt und plaudert weiter.', icon: '💬', hint: 'versteht ihn, aber nichts aus dieser Liste passt' },
    versteht_nicht: { text: 'Vovó versteht dich nicht.', icon: '❓', hint: 'versteht nicht, was er will' },
  },
  needs: [
    { action: 'wasser', task: 'Du hast großen Durst. Bitte um Wasser.', check: 'Bitte um Wasser oder sag, dass du Durst hast.', says: 'Senta, meu bem! O almoço está pronto.', saysDe: 'Setz dich, Schatz! Das Mittagessen ist fertig.', words: [{ pt: 'a água', de: 'das Wasser' }, { pt: 'querer', de: 'wollen' }] },
    { action: 'gabel', task: 'Dir fehlt eine Gabel. Bitte darum.', check: 'Bitte um eine Gabel oder sag, dass du keine hast.', says: 'Pode comer, está quentinho!', saysDe: 'Du kannst essen, es ist schön warm!', words: [{ pt: 'o garfo', de: 'die Gabel' }, { pt: 'precisar de', de: 'brauchen' }] },
    { action: 'salz', task: 'Das Essen schmeckt fade. Bitte um Salz.', check: 'Bitte um Salz.', says: 'E aí, gostou da comida?', saysDe: 'Und, schmeckt dir das Essen?', words: [{ pt: 'o sal', de: 'das Salz' }, { pt: 'passar', de: 'reichen' }] },
    { action: 'aufhoeren', task: 'Vovó will dir den Teller zum dritten Mal füllen. Sag, dass du satt bist.', check: 'Sag, dass du satt bist oder nichts mehr möchtest.', says: 'Quer mais um pouco?', saysDe: 'Möchtest du noch ein bisschen?', words: [{ pt: 'satisfeito / satisfeita', de: 'satt' }, { pt: 'estar', de: 'sein (Zustand)' }] },
    { action: 'bad', task: 'Es wird dringend. Frag, wo das Bad ist.', check: 'Frag, wo das Bad ist.', says: 'Vou fazer um cafezinho!', saysDe: 'Ich mache ein Käffchen!', words: [{ pt: 'o banheiro', de: 'das Bad' }, { pt: 'onde', de: 'wo' }] },
  ],
};

const bakery = {
  id: 'baeckerei',
  title: 'In der Bäckerei',
  view: {
    counter: true,
    face: '👩‍🍳', who: 'Die Verkäuferin', loading: 'Die Verkäuferin holt Brötchen aus dem Ofen…', listening: 'Sie hört zu…', arrived: 'Bei ihr kam an',
    lastHeart: 'Das war zu viel: Du verschwindest unter einem Berg Brötchen. Sie gräbt dich aus.',
    won: 'Das Frühstück ist gerettet', lost: 'Unter Brötchen begraben', rescue: 'Sie gräbt dich wieder aus, mit der Brotzange.',
  },
  role: {
    intro: 'eine Verkäuferin in einer brasilianischen Bäckerei, die nur brasilianisches Portugiesisch versteht. Ein Kunde steht an ihrer Theke und lernt die Sprache.',
    name: 'Verkäuferin', key: 'verkaeuferin', guest: 'Kunde', guestObject: 'den Kunden', guestOf: 'des Kunden', place: 'in einer Bäckerei',
  },
  amounts: 'die Zahl, die er sagt: bei Käse und Schinken in Gramm, sonst die Stückzahl. Zahlen gelten genau so, wie sie dastehen, auch wenn sie ungewöhnlich groß oder klein sind. 0, wenn er keine Zahl und keine Menge nennt',
  actions: {
    broetchen: { text: 'Sie packt dir ein Brötchen ein.', icon: '🥖', many: 'Sie packt dir {n} Brötchen ein.', hint: 'packt Brötchen ein, wenn er Brot oder Brötchen möchte' },
    kaesebaellchen: { text: 'Sie packt dir ein Käsebällchen ein.', icon: '🧆', many: 'Sie packt dir {n} Käsebällchen ein.', hint: 'packt Käsebällchen ein (pão de queijo)' },
    kuchen: { text: 'Sie gibt dir ein Stück Kuchen.', icon: '🍰', many: 'Sie gibt dir {n} Stück Kuchen.', hint: 'gibt Kuchen oder anderes süßes Gebäck' },
    kaese: { text: 'Sie legt dir einen ganzen Laib Käse hin.', icon: '🧀', weigh: 'Käse', hint: 'wiegt Käse ab' },
    schinken: { text: 'Sie legt dir einen ganzen Schinken hin.', icon: '🥓', weigh: 'Schinken', hint: 'wiegt Schinken oder Wurst ab' },
    butter: { text: 'Sie gibt dir ein Stück Butter.', icon: '🧈', many: 'Sie gibt dir {n} Stück Butter.', hint: 'gibt Butter' },
    kaffee_ohne: { text: 'Sie gibt dir einen Kaffee ohne Zucker.', icon: '☕', many: 'Sie gibt dir {n} Kaffee ohne Zucker.', hint: 'gibt Kaffee ohne Zucker, nur wenn er ausdrücklich keinen Zucker möchte' },
    kaffee_mit: { text: 'Sie gibt dir einen sehr süßen Kaffee.', icon: '☕🍬', many: 'Sie gibt dir {n} sehr süße Kaffee.', hint: 'gibt gesüßten Kaffee, auch wenn er Kaffee bestellt und Zucker nicht erwähnt' },
    milch: { text: 'Sie gibt dir ein Glas Milch.', icon: '🥛', many: 'Sie gibt dir {n} Gläser Milch.', hint: 'gibt Milch, wenn er nur Milch ohne Kaffee möchte' },
    saft: { text: 'Sie gibt dir ein Glas Saft.', icon: '🧃', many: 'Sie gibt dir {n} Gläser Saft.', hint: 'gibt Saft' },
    wasser: { text: 'Sie gibt dir ein Glas Wasser.', icon: '💧', many: 'Sie gibt dir {n} Gläser Wasser.', hint: 'gibt Wasser' },
    zucker: { text: 'Sie reicht dir ein Päckchen Zucker.', icon: '🍬', many: 'Sie reicht dir {n} Päckchen Zucker.', hint: 'reicht nur Zucker, ohne Kaffee' },
    preis: { text: 'Sie nennt dir den Preis.', icon: '🧾', hint: 'nennt den Preis, wenn er danach oder nach der Rechnung fragt' },
    karte: { text: 'Sie hält dir das Kartengerät hin.', icon: '💳', hint: 'hält das Kartengerät hin, wenn er mit Karte zahlen möchte oder fragt, ob das geht' },
    bargeld: { text: 'Sie wartet auf dein Bargeld.', icon: '💵', hint: 'wartet auf Bargeld, wenn er bar zahlen möchte' },
    tuete: { text: 'Sie gibt dir eine Tüte.', icon: '🛍️', many: 'Sie gibt dir {n} Tüten.', hint: 'gibt eine Tüte' },
    uhrzeit: { text: 'Sie sagt dir, wie spät es ist.', icon: '🕗', hint: 'sagt die Uhrzeit oder wann geöffnet ist' },
    plaudern: { text: 'Sie lächelt und plaudert weiter.', icon: '💬', hint: 'versteht ihn, aber nichts aus dieser Liste passt' },
    versteht_nicht: { text: 'Sie versteht dich nicht.', icon: '❓', hint: 'versteht nicht, was er will' },
  },
  needs: [
    { action: 'broetchen', amount: 4, task: 'Die Familie wartet aufs Frühstück. Bestell vier Brötchen.', check: 'Bestell vier Brötchen.', says: 'Bom dia! O que vai querer?', saysDe: 'Guten Morgen! Was darf es sein?', words: [{ pt: 'o pão, os pães', de: 'das Brötchen, die Brötchen' }, { pt: 'quatro', de: 'vier' }] },
    { action: 'kaese', amount: 200, task: 'Dazu gehört Käse. Bestell 200 Gramm.', check: 'Bestell 200 Gramm Käse. Beides ist richtig: duzentos gramas und duzentas gramas.', says: 'Mais alguma coisa?', saysDe: 'Noch etwas?', words: [{ pt: 'o queijo', de: 'der Käse' }, { pt: 'duzentos gramas', de: '200 Gramm' }] },
    { action: 'kaffee_ohne', task: 'Du magst deinen Kaffee nicht süß. Bestell einen ohne Zucker.', check: 'Bestell einen Kaffee ohne Zucker, kurz oder als ganzer Satz.', says: 'E para beber?', saysDe: 'Und zu trinken?', words: [{ pt: 'o café', de: 'der Kaffee' }, { pt: 'sem', de: 'ohne' }, { pt: 'o açúcar', de: 'der Zucker' }] },
    { action: 'preis', task: 'Du hast alles. Frag, was es kostet.', check: 'Frag nach dem Preis oder nach der Rechnung. Kosten heißt custar, costar ist Spanisch.', says: 'Prontinho, está tudo aqui!', saysDe: 'So, hier ist alles!', words: [{ pt: 'quanto', de: 'wie viel' }, { pt: 'custar', de: 'kosten' }] },
    { action: 'karte', task: 'Du hast kein Bargeld dabei. Sag, dass du mit Karte zahlst.', check: 'Sag, dass du mit Karte zahlst, oder frag, ob das geht.', says: 'São vinte e cinco reais.', saysDe: 'Das macht 25 Reais.', words: [{ pt: 'o cartão', de: 'die Karte' }, { pt: 'pagar', de: 'zahlen' }] },
  ],
};

export const SCENES = [table, bakery];

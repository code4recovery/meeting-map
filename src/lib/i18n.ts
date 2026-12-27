/** The interface in English, Spanish and French, chosen from the browser's preferred languages. */

const LANGUAGES = ['en', 'es', 'fr'] as const;
export type Language = (typeof LANGUAGES)[number];

/** The first preferred language we have, with its region ("es-MX") for dates and numbers. */
export function pickLocale(preferred: readonly string[]): { lang: Language; locale: string } {
  for (const locale of preferred) {
    const lang = LANGUAGES.find((l) => l === locale.toLowerCase().split('-')[0]);
    if (lang) return { lang, locale };
  }
  return { lang: 'en', locale: 'en' };
}

export const { lang, locale } = pickLocale(globalThis.navigator?.languages ?? []);

const capitalize = (s: string) => s.charAt(0).toLocaleUpperCase() + s.slice(1);

function weekdays(style: 'long' | 'short'): string[] {
  const format = new Intl.DateTimeFormat(locale, { weekday: style, timeZone: 'UTC' });
  // January 2, 2000 was a Sunday.
  return Array.from({ length: 7 }, (_, i) => capitalize(format.format(Date.UTC(2000, 0, 2 + i)).replace('.', '')));
}
/** Sunday first. */
export const dayNames = weekdays('long');
export const shortDayNames = weekdays('short');

export const formatNumber = (n: number) => n.toLocaleString(locale);

const languageNames = new Intl.DisplayNames([locale], { type: 'language' });
export const languageName = (code: string) => capitalize(languageNames.of(code) ?? code);

const en = {
  title: 'Meeting Finder',
  description: 'Find recovery meetings near you, in person or online.',
  welcome: [
    'This is a test by Code for Recovery volunteers, who are exploring new designs for a web-based meeting finder.',
    'The meetings come from the feeds of AA service entities that have opted into open feed sharing.',
  ],
  welcomeQuestion: 'To continue, what year was AA founded?',
  welcomeWrong: 'That’s not the year. Please try again.',
  welcomeContinue: 'Continue',

  searchPlaceholder: 'City, address, meeting',
  searchLabel: 'Search for a place or a meeting',
  clearSearch: 'Clear search',
  nearMe: 'Nearby',
  locationUnavailable: 'Your location isn’t available. Allow location access in your browser, or search for your city.',
  places: 'Places',

  day: 'Day',
  today: 'Today',
  tomorrow: 'Tomorrow',
  earlierToday: 'Earlier today',
  anyDay: 'Any day',
  byAppointment: 'By appointment',
  byAppointmentShort: 'By appt.',
  timeVaries: 'Time varies',
  timeRange: (start: string, end: string) => `${start} to ${end}`,
  inProgress: 'In progress',
  inMinutes: (n: number) => `In ${n} min`,

  attendance: 'Attendance',
  inPerson: 'In person',
  online: 'Online',
  /** Follows the two choices above it in a list. */
  anyAttendance: 'Any',
  alsoOnline: 'Also online',

  savedMeetings: 'Saved meetings',
  savedCount: (n: number) => `Saved meetings, ${n}`,
  save: (name: string) => `Save ${name}`,
  saveMeeting: 'Save meeting',
  unsaveMeeting: 'Remove from saved',

  meetingTypes: 'Meeting types',
  typesChosen: (n: number) => `Meeting types, ${n} chosen`,
  removeFilter: (name: string) => `Remove filter ${name}`,
  exclude: 'Exclude',
  excluded: 'Excluded',
  excludeType: (name: string) => `Exclude ${name}`,
  stopExcluding: (name: string) => `Stop excluding ${name}`,
  reset: 'Reset',
  /** The exclude icon goes between the two. */
  typesHelp: ['Check the types a meeting must have, or use', 'to leave a type out. Your choices are remembered.'],
  noTypes: 'No meeting types in this area yet. Try moving the map.',
  groups: { communities: 'Communities', format: 'Format', features: 'Features', language: 'Language' },
  showMeetings: (n: number) => `Show ${formatNumber(n)} ${n === 1 ? 'meeting' : 'meetings'}`,

  allMeetings: 'All meetings',
  inThisArea: (n: number) => `${formatNumber(n)} ${n === 1 ? 'meeting' : 'meetings'} in this area`,
  withinDistance: (n: number, distance: string) => `${formatNumber(n)} ${n === 1 ? 'meeting' : 'meetings'} within ${distance}`,
  /** Day is null for today. */
  onOtherDays: (n: number, day: string | null) => `None ${day ? `on ${day}` : 'today'}. ${formatNumber(n)} on other days.`,
  zoomForAll: 'Zoom in to see them all.',
  pickDayForAll: 'Pick one day to see them all.',

  noSaved: 'No saved meetings',
  noSavedHelp: 'Tap the heart on any meeting to keep it here. Saved meetings stay on this device.',
  whereLooking: 'Where are you looking?',
  whereLookingHelp: 'Search for a city or address, choose Nearby, or zoom in on the map.',
  linkMissing: 'That meeting isn’t listed anymore.',
  loadFailed: 'Meetings couldn’t be loaded',
  loadFailedHelp: 'The meeting service didn’t respond. Check your connection and try again.',
  tryAgain: 'Try again',
  loading: 'Loading meetings…',
  noMatch: 'No meetings match',
  noMatchHelp: 'Try another day, a wider area, or fewer filters.',
  noMatchAnyDay: 'None on other days either. Try a wider area or fewer filters.',
  searchWithin: (distance: string) => `Search within ${distance}`,
  clearFilters: 'Clear filters',

  back: 'Back',
  directions: 'Directions',
  joinOnline: 'Join online',
  callIn: 'Call in',
  addToCalendar: 'Add to calendar',
  share: 'Share',
  otherCalendars: 'Apple, Outlook or other',
  location: 'Location',
  approximate: 'Only an approximate location is listed.',
  jumpToLocation: 'Jump to location',
  joiningOnline: 'Joining online',
  notes: 'Notes',
  group: 'Group',
  website: 'Website',
  othersHere: (n: number) => `${formatNumber(n)} other ${n === 1 ? 'meeting' : 'meetings'} at this location`,
  /** A heading, above the service entity's name. */
  providedBy: 'Listing provided by',
  email: 'Email',
  phone: 'Phone',
  updated: (date: string) => `Updated ${date}`,

  expandPanel: 'Expand panel',
  collapsePanel: 'Collapse panel',
  map: 'Map of meetings',
  yourLocation: 'Your location',
  zoomIn: 'Zoom in',
  zoomOut: 'Zoom out',
  mapCredits: 'Show or hide map credits',
};

export type Messages = typeof en;

const es: Messages = {
  title: 'Buscador de reuniones',
  description: 'Encuentra reuniones de recuperación cerca de ti, presenciales o en línea.',
  welcome: [
    'Esta es una prueba de voluntarios de Code for Recovery, que exploran nuevos diseños para un buscador de reuniones en la web.',
    'Las reuniones provienen de los datos de entidades de servicio de AA que han aceptado compartirlos abiertamente.',
  ],
  welcomeQuestion: 'Para continuar, ¿en qué año se fundó AA?',
  welcomeWrong: 'Ese no es el año. Inténtalo de nuevo.',
  welcomeContinue: 'Continuar',

  searchPlaceholder: 'Ciudad o reunión',
  searchLabel: 'Buscar un lugar o una reunión',
  clearSearch: 'Borrar búsqueda',
  nearMe: 'Cerca de mí',
  locationUnavailable: 'Tu ubicación no está disponible. Permite el acceso a la ubicación en tu navegador o busca tu ciudad.',
  places: 'Lugares',

  day: 'Día',
  today: 'Hoy',
  tomorrow: 'Mañana',
  earlierToday: 'Más temprano hoy',
  anyDay: 'Cualquier día',
  byAppointment: 'Con cita previa',
  byAppointmentShort: 'Con cita',
  timeVaries: 'Horario variable',
  timeRange: (start, end) => `${start} a ${end}`,
  inProgress: 'En curso',
  inMinutes: (n) => `En ${n} min`,

  attendance: 'Modalidad',
  inPerson: 'Presencial',
  online: 'En línea',
  anyAttendance: 'Cualquiera',
  alsoOnline: 'También en línea',

  savedMeetings: 'Reuniones guardadas',
  savedCount: (n) => `Reuniones guardadas, ${n}`,
  save: (name) => `Guardar ${name}`,
  saveMeeting: 'Guardar reunión',
  unsaveMeeting: 'Quitar de guardadas',

  meetingTypes: 'Tipos de reunión',
  typesChosen: (n) => `Tipos de reunión, ${n} ${n === 1 ? 'elegido' : 'elegidos'}`,
  removeFilter: (name) => `Quitar filtro ${name}`,
  exclude: 'Excluir',
  excluded: 'Excluido',
  excludeType: (name) => `Excluir ${name}`,
  stopExcluding: (name) => `Dejar de excluir ${name}`,
  reset: 'Restablecer',
  typesHelp: ['Marca los tipos que debe tener una reunión, o usa', 'para descartar un tipo. Tus preferencias se guardan.'],
  noTypes: 'Aún no hay tipos de reunión en esta zona. Prueba a mover el mapa.',
  groups: { communities: 'Comunidades', format: 'Formato', features: 'Características', language: 'Idioma' },
  showMeetings: (n) => `Mostrar ${formatNumber(n)} ${n === 1 ? 'reunión' : 'reuniones'}`,

  allMeetings: 'Todas las reuniones',
  inThisArea: (n) => `${formatNumber(n)} ${n === 1 ? 'reunión' : 'reuniones'} en esta zona`,
  withinDistance: (n, distance) => `${formatNumber(n)} ${n === 1 ? 'reunión' : 'reuniones'} a menos de ${distance}`,
  onOtherDays: (n, day) => `Ninguna ${day ? `el ${day.toLocaleLowerCase()}` : 'hoy'}. ${formatNumber(n)} en otros días.`,
  zoomForAll: 'Acerca el mapa para verlas todas.',
  pickDayForAll: 'Elige un día para verlas todas.',

  noSaved: 'No hay reuniones guardadas',
  noSavedHelp: 'Toca el corazón de una reunión para guardarla aquí. Las reuniones guardadas se quedan en este dispositivo.',
  whereLooking: '¿Dónde quieres buscar?',
  whereLookingHelp: 'Busca una ciudad o dirección, elige Cerca de mí o acerca el mapa.',
  linkMissing: 'Esa reunión ya no aparece en el listado.',
  loadFailed: 'No se pudieron cargar las reuniones',
  loadFailedHelp: 'El servicio de reuniones no respondió. Revisa tu conexión e inténtalo de nuevo.',
  tryAgain: 'Reintentar',
  loading: 'Cargando reuniones…',
  noMatch: 'No hay reuniones que coincidan',
  noMatchHelp: 'Prueba con otro día, una zona más amplia o menos filtros.',
  noMatchAnyDay: 'Tampoco hay en otros días. Prueba con una zona más amplia o menos filtros.',
  searchWithin: (distance) => `Buscar a menos de ${distance}`,
  clearFilters: 'Borrar filtros',

  back: 'Atrás',
  directions: 'Cómo llegar',
  joinOnline: 'Unirse en línea',
  callIn: 'Por teléfono',
  addToCalendar: 'Añadir al calendario',
  share: 'Compartir',
  otherCalendars: 'Apple, Outlook u otro',
  location: 'Lugar',
  approximate: 'Solo se indica una ubicación aproximada.',
  jumpToLocation: 'Ver en el mapa',
  joiningOnline: 'Cómo unirse en línea',
  notes: 'Notas',
  group: 'Grupo',
  website: 'Sitio web',
  othersHere: (n) => `${formatNumber(n)} ${n === 1 ? 'reunión más' : 'reuniones más'} en este lugar`,
  providedBy: 'Información proporcionada por',
  email: 'Correo',
  phone: 'Teléfono',
  updated: (date) => `Actualizado: ${date}`,

  expandPanel: 'Ampliar panel',
  collapsePanel: 'Contraer panel',
  map: 'Mapa de reuniones',
  yourLocation: 'Tu ubicación',
  zoomIn: 'Acercar',
  zoomOut: 'Alejar',
  mapCredits: 'Mostrar u ocultar los créditos del mapa',
};

const fr: Messages = {
  title: 'Trouver une réunion',
  description: 'Trouvez des réunions de rétablissement près de chez vous, en personne ou en ligne.',
  welcome: [
    'Ceci est un essai mené par des bénévoles de Code for Recovery, qui explorent de nouvelles interfaces pour un outil de recherche de réunions sur le web.',
    'Les réunions proviennent des données d’entités de service des AA qui ont accepté de les partager ouvertement.',
  ],
  welcomeQuestion: 'Pour continuer, en quelle année les AA ont-ils été fondés ?',
  welcomeWrong: 'Ce n’est pas la bonne année. Veuillez réessayer.',
  welcomeContinue: 'Continuer',

  searchPlaceholder: 'Ville ou réunion',
  searchLabel: 'Rechercher un lieu ou une réunion',
  clearSearch: 'Effacer la recherche',
  nearMe: 'Près de moi',
  locationUnavailable: 'Votre position n’est pas disponible. Autorisez l’accès à la position dans votre navigateur ou cherchez votre ville.',
  places: 'Lieux',

  day: 'Jour',
  today: 'Aujourd’hui',
  tomorrow: 'Demain',
  earlierToday: 'Plus tôt aujourd’hui',
  anyDay: 'Tous les jours',
  byAppointment: 'Sur rendez-vous',
  byAppointmentShort: 'Sur RDV',
  timeVaries: 'Heure variable',
  timeRange: (start, end) => `${start} à ${end}`,
  inProgress: 'En cours',
  inMinutes: (n) => `Dans ${n} min`,

  attendance: 'Participation',
  inPerson: 'En personne',
  online: 'En ligne',
  anyAttendance: 'Toutes',
  alsoOnline: 'Aussi en ligne',

  savedMeetings: 'Réunions enregistrées',
  savedCount: (n) => `Réunions enregistrées, ${n}`,
  save: (name) => `Enregistrer ${name}`,
  saveMeeting: 'Enregistrer la réunion',
  unsaveMeeting: 'Retirer des réunions enregistrées',

  meetingTypes: 'Types de réunion',
  typesChosen: (n) => `Types de réunion, ${n} ${n <= 1 ? 'choisi' : 'choisis'}`,
  removeFilter: (name) => `Retirer le filtre ${name}`,
  exclude: 'Exclure',
  excluded: 'Exclu',
  excludeType: (name) => `Exclure ${name}`,
  stopExcluding: (name) => `Ne plus exclure ${name}`,
  reset: 'Réinitialiser',
  typesHelp: ['Cochez les types qu’une réunion doit avoir, ou utilisez', 'pour écarter un type. Vos choix sont conservés.'],
  noTypes: 'Aucun type de réunion dans cette zone pour l’instant. Essayez de déplacer la carte.',
  groups: { communities: 'Communautés', format: 'Format', features: 'Caractéristiques', language: 'Langue' },
  showMeetings: (n) => `Afficher ${formatNumber(n)} ${n <= 1 ? 'réunion' : 'réunions'}`,

  allMeetings: 'Toutes les réunions',
  inThisArea: (n) => `${formatNumber(n)} ${n <= 1 ? 'réunion' : 'réunions'} dans cette zone`,
  withinDistance: (n, distance) => `${formatNumber(n)} ${n <= 1 ? 'réunion' : 'réunions'} à moins de ${distance}`,
  onOtherDays: (n, day) => `Aucune ${day ? `le ${day.toLocaleLowerCase()}` : 'aujourd’hui'}. ${formatNumber(n)} les autres jours.`,
  zoomForAll: 'Zoomez pour toutes les voir.',
  pickDayForAll: 'Choisissez un jour pour toutes les voir.',

  noSaved: 'Aucune réunion enregistrée',
  noSavedHelp: 'Touchez le cœur d’une réunion pour la garder ici. Les réunions enregistrées restent sur cet appareil.',
  whereLooking: 'Où cherchez-vous ?',
  whereLookingHelp: 'Cherchez une ville ou une adresse, choisissez Près de moi ou zoomez sur la carte.',
  linkMissing: 'Cette réunion n’est plus répertoriée.',
  loadFailed: 'Impossible de charger les réunions',
  loadFailedHelp: 'Le service des réunions n’a pas répondu. Vérifiez votre connexion et réessayez.',
  tryAgain: 'Réessayer',
  loading: 'Chargement des réunions…',
  noMatch: 'Aucune réunion ne correspond',
  noMatchHelp: 'Essayez un autre jour, une zone plus large ou moins de filtres.',
  noMatchAnyDay: 'Aucune les autres jours non plus. Essayez une zone plus large ou moins de filtres.',
  searchWithin: (distance) => `Chercher à moins de ${distance}`,
  clearFilters: 'Effacer les filtres',

  back: 'Retour',
  directions: 'Itinéraire',
  joinOnline: 'Rejoindre',
  callIn: 'Par téléphone',
  addToCalendar: 'Ajouter au calendrier',
  share: 'Partager',
  otherCalendars: 'Apple, Outlook ou autre',
  location: 'Lieu',
  approximate: 'Seul un emplacement approximatif est indiqué.',
  jumpToLocation: 'Voir sur la carte',
  joiningOnline: 'Rejoindre en ligne',
  notes: 'Remarques',
  group: 'Groupe',
  website: 'Site web',
  othersHere: (n) => `${formatNumber(n)} ${n <= 1 ? 'autre réunion' : 'autres réunions'} à cet endroit`,
  providedBy: 'Fiche fournie par',
  email: 'E-mail',
  phone: 'Téléphone',
  updated: (date) => `Mise à jour : ${date}`,

  expandPanel: 'Agrandir le panneau',
  collapsePanel: 'Réduire le panneau',
  map: 'Carte des réunions',
  yourLocation: 'Votre position',
  zoomIn: 'Zoom avant',
  zoomOut: 'Zoom arrière',
  mapCredits: 'Afficher ou masquer les crédits de la carte',
};

export const msg: Messages = { en, es, fr }[lang];

/**
 * Type names by the English name the API gives, since programs reuse codes for
 * different things. Spoken languages come from the browser instead. A new name
 * shows in English until it's added here: [Spanish, French].
 */
const TYPE_NAMES: Record<string, [es: string, fr: string]> = {
  '11th Step Meditation': ['Meditación del Undécimo Paso', 'Méditation sur la 11e Étape'],
  '12 Steps & 12 Traditions': ['Doce Pasos y Doce Tradiciones', 'Les 12 Étapes et les 12 Traditions'],
  'American Sign Language': ['Lengua de señas americana', 'Langue des signes américaine'],
  'As Bill Sees It': ['Como lo ve Bill', 'Réflexions de Bill'],
  'Babysitting Available': ['Cuidado de niños disponible', 'Garde d’enfants disponible'],
  'Beginners': ['Principiantes', 'Débutants'],
  'Big Book': ['Libro Grande', 'Gros Livre'],
  'Birthday': ['Aniversario', 'Anniversaire'],
  'Bisexual': ['Bisexuales', 'Bisexuels'],
  'Book Study': ['Estudio de libros', 'Étude de livres'],
  'Breakfast': ['Desayuno', 'Petit-déjeuner'],
  'Candlelight': ['A la luz de las velas', 'À la chandelle'],
  'Child-Friendly': ['Se admiten niños', 'Enfants bienvenus'],
  'Chip': ['Entrega de fichas', 'Remise de jetons'],
  'Closed': ['Cerrada', 'Fermée'],
  'Closed Captions': ['Subtítulos', 'Sous-titres'],
  'Concurrent with Al-Anon': ['Simultánea con Al-Anon', 'En même temps qu’Al-Anon'],
  'Concurrent with Alateen': ['Simultánea con Alateen', 'En même temps qu’Alateen'],
  'Cross Talk Permitted': ['Se permite el diálogo directo', 'Échanges directs permis'],
  'Daily Reflections': ['Reflexiones Diarias', 'Réflexions quotidiennes'],
  'Digital Basket': ['Canasta digital', 'Panier numérique'],
  'Discussion': ['Discusión', 'Discussion'],
  'Dual Diagnosis': ['Diagnóstico dual', 'Double diagnostic'],
  'Fragrance Free': ['Sin fragancias', 'Sans parfum'],
  'Gay': ['Gais', 'Gais'],
  'Indigenous': ['Pueblos indígenas', 'Autochtones'],
  'Lesbian': ['Lesbianas', 'Lesbiennes'],
  'Literature': ['Literatura', 'Littérature'],
  'Living Sober': ['Viviendo Sobrio', 'Vivre… sans alcool'],
  'Meditation': ['Meditación', 'Méditation'],
  'Men': ['Hombres', 'Hommes'],
  'Native American': ['Nativos americanos', 'Amérindiens'],
  'Newcomer': ['Recién llegados', 'Nouveaux'],
  'Non-Binary': ['No binarios', 'Non binaires'],
  'Open': ['Abierta', 'Ouverte'],
  'Open to Non-Addicts': ['Abierta a no adictos', 'Ouverte aux non-dépendants'],
  'Outdoor': ['Al aire libre', 'En plein air'],
  'People of Color': ['Personas de color', 'Personnes de couleur'],
  'Persons of Color': ['Personas de color', 'Personnes de couleur'],
  'Professionals': ['Profesionales', 'Professionnels'],
  'Proof of Attendance': ['Comprobante de asistencia', 'Attestation de présence'],
  'Secular': ['Secular', 'Laïque'],
  'Seniors': ['Personas mayores', 'Aînés'],
  'Smoking Permitted': ['Se permite fumar', 'Fumeurs admis'],
  'Speaker': ['Orador', 'Conférencier'],
  'Step Study': ['Estudio de los Pasos', 'Étude des Étapes'],
  'Tradition Study': ['Estudio de las Tradiciones', 'Étude des Traditions'],
  'Transgender': ['Personas transgénero', 'Personnes transgenres'],
  'Wheelchair Access': ['Acceso para silla de ruedas', 'Accessible en fauteuil roulant'],
  'Wheelchair Accessible': ['Acceso para silla de ruedas', 'Accessible en fauteuil roulant'],
  'Wheelchair-Accessible Bathroom': ['Baño accesible en silla de ruedas', 'Toilettes accessibles en fauteuil roulant'],
  'Women': ['Mujeres', 'Femmes'],
  'Young People': ['Jóvenes', 'Jeunes'],
};

export function typeName(name: string, to: Language = lang): string {
  if (to === 'en' || !Object.hasOwn(TYPE_NAMES, name)) return name;
  return TYPE_NAMES[name][to === 'es' ? 0 : 1];
}

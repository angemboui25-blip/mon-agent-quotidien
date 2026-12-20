import type { PermissionKey, PermissionsState } from '../types.ts';

export interface PermissionDefinition {
  key: PermissionKey;
  title: string;
  description: string;
  capabilityWhenEnabled: string;
  androidPermissions: string[];
  androidCategory: 'Runtime' | 'Accès spécial' | 'Intent / Sans permission';
  androidNotes: string;
  strictMinimum: boolean;
  manifestIncluded: boolean;
  explanationTitle: string;
  explanationBody: string;
  fallbackSummary: string;
}

export const PERMISSION_DEFINITIONS: PermissionDefinition[] = [
  {
    key: 'microphone',
    title: 'Microphone',
    description: 'Écoute vocale et dictée de vos demandes uniquement quand vous appuyez sur Micro.',
    capabilityWhenEnabled: 'Dicter vos demandes à Adrien en français',
    androidPermissions: ['android.permission.RECORD_AUDIO'],
    androidCategory: 'Runtime',
    androidNotes: 'Demandée uniquement au clic sur Micro, jamais au démarrage.',
    strictMinimum: true,
    manifestIncluded: true,
    explanationTitle: 'Autoriser le microphone ?',
    explanationBody:
      'Utilisé uniquement lorsque vous appuyez sur le bouton Micro pour transcrire votre voix en texte. Aucun enregistrement en arrière-plan.',
    fallbackSummary: 'Sans le micro, la saisie texte reste pleinement disponible.',
  },
  {
    key: 'overlay',
    title: 'Bulle flottante (superposition)',
    description: 'Affiche l’avatar flottant Adrien au-dessus des autres applications.',
    capabilityWhenEnabled: 'Afficher la bulle flottante par-dessus vos applications',
    androidPermissions: [
      'android.permission.SYSTEM_ALERT_WINDOW',
      'android.permission.FOREGROUND_SERVICE',
      'android.permission.FOREGROUND_SERVICE_SPECIAL_USE',
    ],
    androidCategory: 'Accès spécial',
    androidNotes: 'Réglage Android : « Superposition à d’autres applis » (activé seulement à la demande).',
    strictMinimum: true,
    manifestIncluded: true,
    explanationTitle: 'Activer la bulle par-dessus vos apps ?',
    explanationBody:
      'Permet d’afficher l’assistant compact Adrien au-dessus des autres applications sur Android via un service dédié uniquement quand vous le lancez.',
    fallbackSummary: 'Sans surimpression native, la bulle intégrée dans Adrien reste utilisable.',
  },
  {
    key: 'notifications',
    title: 'Notifications de rappels',
    description: 'Envoie une alerte locale pour vos rappels enregistrés.',
    capabilityWhenEnabled: 'Recevoir une notification quand un rappel est enregistré',
    androidPermissions: ['android.permission.POST_NOTIFICATIONS'],
    androidCategory: 'Runtime',
    androidNotes: 'Requise dès Android 13, demandée uniquement lors du premier rappel.',
    strictMinimum: true,
    manifestIncluded: true,
    explanationTitle: 'Activer les notifications ?',
    explanationBody:
      'Utilisées uniquement pour afficher vos rappels personnels localement sur cet appareil.',
    fallbackSummary: 'Sans notifications, vos rappels restent visibles dans le panneau Rappels.',
  },
  {
    key: 'screenScan',
    title: 'Lecture d’écran / Capture ponctuelle',
    description: 'Analyse une image ou capture choisie explicitement par vous, jamais en continu.',
    capabilityWhenEnabled: 'Analyser une capture d’écran ou photo jointe à la demande',
    androidPermissions: ['Intent système / Sélecteur d’image'],
    androidCategory: 'Intent / Sans permission',
    androidNotes: 'Hors manifeste strict : passe par le sélecteur de capture sans service d’accessibilité permanent.',
    strictMinimum: false,
    manifestIncluded: false,
    explanationTitle: 'Analyser une capture à la demande ?',
    explanationBody:
      'Adrien n’observe jamais votre écran en continu : vous choisissez l’image ou la capture au moment exact de la demande.',
    fallbackSummary: 'Vous pouvez toujours importer une image ou poser votre question par écrit.',
  },
  {
    key: 'contacts',
    title: 'Contacts (sélecteur à la demande)',
    description: 'Aucune permission READ_CONTACTS permanente dans l’APK : les brouillons fonctionnent sans accès global au carnet.',
    capabilityWhenEnabled: 'Retrouver un prénom via le sélecteur ponctuel ou vos contacts locaux',
    androidPermissions: ['Retirée du manifeste (zéro READ_CONTACTS)'],
    androidCategory: 'Intent / Sans permission',
    androidNotes: 'Principe de moindre privilège : utilisez le carnet local Adrien ou saisissez le numéro au besoin.',
    strictMinimum: false,
    manifestIncluded: false,
    explanationTitle: 'Ajouter un contact manuellement ?',
    explanationBody:
      'L’APK ne demande pas READ_CONTACTS en permanence pour protéger votre carnet d’adresses.',
    fallbackSummary: 'Les liens WhatsApp, SMS et mail fonctionnent en brouillon avec copie directe.',
  },
  {
    key: 'phoneSms',
    title: 'Téléphone, SMS et Mail',
    description: 'Ouvre le composeur ou un brouillon pré-rempli via liens système sans envoi silencieux.',
    capabilityWhenEnabled: 'Préparer un appel, SMS ou mail (tel:, sms:, mailto:)',
    androidPermissions: ['ACTION_DIAL / ACTION_SENDTO (sans permission dangereuse)'],
    androidCategory: 'Intent / Sans permission',
    androidNotes: 'CALL_PHONE et SEND_SMS sont volontairement absentes du manifeste.',
    strictMinimum: false,
    manifestIncluded: false,
    explanationTitle: 'Ouvrir l’application de message ou téléphone ?',
    explanationBody:
      'Adrien prépare uniquement un brouillon ou compose le numéro : rien n’est envoyé sans votre validation.',
    fallbackSummary: 'Un bouton « Copier le texte » et les liens directs restent toujours affichés.',
  },
  {
    key: 'media',
    title: 'Photos et images',
    description: 'Utilise le sélecteur système ponctuel au clic, sans accès global à la galerie.',
    capabilityWhenEnabled: 'Joindre une photo ponctuellement pour analyse',
    androidPermissions: ['Photo Picker système (zéro READ_MEDIA_*)'],
    androidCategory: 'Intent / Sans permission',
    androidNotes: 'Aucune permission stockage large déclarée dans AndroidManifest.xml.',
    strictMinimum: false,
    manifestIncluded: false,
    explanationTitle: 'Joindre une image ?',
    explanationBody:
      'Seule l’image que vous sélectionnez ponctuellement est transmise pour analyse.',
    fallbackSummary: 'Sans image jointe, vous pouvez décrire la question par texte.',
  },
  {
    key: 'appsAccessibility',
    title: 'Liens d’applications (WhatsApp, Telegram)',
    description: 'Déclaré via <queries> ciblées sans QUERY_ALL_PACKAGES ni Accessibilité.',
    capabilityWhenEnabled: 'Ouvrir WhatsApp, Telegram, SMS ou Mail avec brouillon prêt',
    androidPermissions: ['<queries> ciblées (zéro QUERY_ALL_PACKAGES)'],
    androidCategory: 'Intent / Sans permission',
    androidNotes: 'Visibilité strictement limitée aux applications de messagerie supportées.',
    strictMinimum: false,
    manifestIncluded: false,
    explanationTitle: 'Ouvrir une application externe ?',
    explanationBody:
      'Ouvre un brouillon pré-rempli via un lien standard sans inspecter la liste complète de vos applis.',
    fallbackSummary: 'Si l’app est absente ou bloquée, copiez simplement le texte du brouillon.',
  },
];

export const SECURITY_RULE_TEXT =
  'Adrien applique le moindre privilège : aucune demande au démarrage, zéro permission « tout autorisé », et aucun mot de passe, code PIN ou donnée bancaire lu.';

export const SCREEN_SCAN_PRIVACY_TEXT =
  'L’analyse d’écran ne se fait qu’à votre demande explicite et jamais en continu sans action.';

export const STRICT_APK_MANIFEST_PERMISSIONS = [
  'android.permission.INTERNET',
  'android.permission.ACCESS_NETWORK_STATE',
  'android.permission.RECORD_AUDIO',
  'android.permission.POST_NOTIFICATIONS',
  'android.permission.SYSTEM_ALERT_WINDOW',
  'android.permission.FOREGROUND_SERVICE',
  'android.permission.FOREGROUND_SERVICE_SPECIAL_USE',
];

export function buildAndroidManifestSnippet(permissions: PermissionsState): string {
  const lines = [
    '    <uses-permission android:name="android.permission.INTERNET" />',
    '    <uses-permission android:name="android.permission.ACCESS_NETWORK_STATE" />',
  ];

  if (permissions.microphone !== 'denied' && permissions.microphone !== 'blocked' && permissions.microphone !== 'unsupported') {
    lines.push('    <uses-permission android:name="android.permission.RECORD_AUDIO" />');
  }
  if (permissions.notifications !== 'denied' && permissions.notifications !== 'blocked' && permissions.notifications !== 'unsupported') {
    lines.push('    <uses-permission android:name="android.permission.POST_NOTIFICATIONS" />');
  }
  if (permissions.overlay !== 'denied' && permissions.overlay !== 'blocked' && permissions.overlay !== 'unsupported') {
    lines.push('    <uses-permission android:name="android.permission.SYSTEM_ALERT_WINDOW" />');
    lines.push('    <uses-permission android:name="android.permission.FOREGROUND_SERVICE" />');
    lines.push('    <uses-permission android:name="android.permission.FOREGROUND_SERVICE_SPECIAL_USE" />');
  }

  return [
    '<!-- Manifeste APK strict minimum pour Adrien (zéro READ_CONTACTS, zéro CALL_PHONE, zéro QUERY_ALL_PACKAGES) -->',
    '<manifest xmlns:android="http://schemas.android.com/apk/res/android">',
    ...lines,
    '    <queries>',
    '        <package android:name="com.whatsapp" />',
    '        <package android:name="org.telegram.messenger" />',
    '        <intent><action android:name="android.intent.action.VIEW" /><data android:scheme="https" /></intent>',
    '        <intent><action android:name="android.intent.action.DIAL" /><data android:scheme="tel" /></intent>',
    '        <intent><action android:name="android.intent.action.SENDTO" /><data android:scheme="smsto" /></intent>',
    '        <intent><action android:name="android.intent.action.SENDTO" /><data android:scheme="mailto" /></intent>',
    '    </queries>',
    '    <application android:label="Adrien">',
    '        <!-- MainActivity Capacitor + AdrienOverlayService (specialUse) -->',
    '    </application>',
    '</manifest>',
  ].join('\n');
}

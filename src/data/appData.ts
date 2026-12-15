import type { StrategyTip, UserProfile } from '../types';
import heroStadiumImg from '../assets/images/hero_stadium_pitch_1794562425418.jpg';
import expertAvatarImg from '../assets/images/avatar_bruno_expert_1794562428916.jpg';

export const HERO_IMAGE = heroStadiumImg;
export const EXPERT_AVATAR = expertAvatarImg;

export const DEFAULT_USER_PROFILE: UserProfile = {
  fullName: '',
  email: '',
  favoriteClub: 'Paris SG',
  preferredLeague: 'Ligue 1',
  bankroll: 250,
  riskProfile: 'equilibre',
  theme: 'light',
  notifications: {
    dailyMatches: true,
    preMatchAlerts: true,
    majorNews: false,
  },
};

export const TIPS_DATA: StrategyTip[] = [
  {
    id: 'tip-01',
    orderLabel: '01',
    title: 'Gérer son capital en unités fixes (1 % à 5 %)',
    category: 'Gestion de capital',
    level: 'Essentiel',
    summary:
      'Diviser son budget dédié en unités fixes protège contre les séries négatives et stabilise la progression sur la saison.',
    steps: [
      'Définissez un capital mensuel strictement dédié au sport, totalement séparé de vos dépenses courantes.',
      'Limitez chaque sélection à 1 % (prudent), 2–3 % (équilibré) ou 5 % maximum (dynamique) de ce capital.',
      'Réévaluez la valeur de votre unité uniquement en fin de mois, jamais après une seule rencontre.',
    ],
    practicalExample:
      'Avec un capital de 200 €, une mise équilibrée de 3 % représente 6 € par sélection, permettant d’absorber les aléas sans pression émotionnelle.',
  },
  {
    id: 'tip-02',
    orderLabel: '02',
    title: 'Analyser la dynamique réelle domicile / extérieur',
    category: 'Analyse tactique',
    level: 'Essentiel',
    summary:
      'Un classement général masque souvent d’importants écarts entre les performances d’une équipe à domicile et à l’extérieur.',
    steps: [
      'Comparez la moyenne de buts marqués et encaissés sur les 5 dernières journées plutôt que sur un seul résultat marquant.',
      'Vérifiez le calendrier récent : un enchaînement coupe d’Europe + championnat entraîne souvent une rotation d’effectif.',
      'Privilégiez les rencontres où au moins 5 matchs officiels par équipe permettent une lecture statistique cohérente.',
    ],
    practicalExample:
      'Une équipe classée 8e mais invaincue à domicile depuis 6 matchs face à un adversaire fragile hors de ses bases offre une lecture bien plus fiable en Double chance 1N.',
  },
  {
    id: 'tip-03',
    orderLabel: '03',
    title: 'Éviter les combinés trop longs et privilégier la sélectivité',
    category: 'Gestion de capital',
    level: 'Intermédiaire',
    summary:
      'Chaque match ajouté à un combiné multiplie la variance : la discipline consiste à choisir peu de matchs mais mieux documentés.',
    steps: [
      'Limitez vos tickets à 1 sélection simple ou 2 à 3 sélections maximum disposant de statistiques vérifiées.',
      'Ne mélangez pas plusieurs marchés dépendants sur une même rencontre sans cohérence tactique.',
      'Notez chaque résultat dans un suivi personnel pour identifier les championnats que vous maîtrisez le mieux.',
    ],
    practicalExample:
      'Deux sélections à 70 % de probabilité estimée offrent 49 % de réussite conjointe, contre moins de 17 % pour un combiné de 5 matchs au même niveau.',
  },
  {
    id: 'tip-04',
    orderLabel: '04',
    title: 'Lire les marchés Plus/Moins de buts et BTTS avec rigueur',
    category: 'Analyse tactique',
    level: 'Intermédiaire',
    summary:
      'Les marchés de buts dépendent avant tout de l’équilibre attaque/défense des deux adversaires et du rythme du championnat.',
    steps: [
      'Repérez les affiches où les deux équipes marquent et concèdent régulièrement plus de 1,3 but par match pour le marché BTTS.',
      'Sur les oppositions entre blocs bas disciplinés, examinez le marché Moins de 2,5 buts plutôt qu’un 1N2 incertain.',
      'Écartez les rencontres sans statistiques suffisantes ou dont l’enjeu favorise un match fermé imprévisible.',
    ],
    practicalExample:
      'Deux formations tournant respectivement à 1,9 et 1,6 but marqué par match avec plus de 1,3 but encaissé présentent un profil naturel pour Plus de 2,5 buts.',
  },
  {
    id: 'tip-05',
    orderLabel: '05',
    title: 'Maîtriser la psychologie et ne jamais chercher à se refaire',
    category: 'Psychologie',
    level: 'Avancé',
    summary:
      'La majorité des erreurs proviennent de décisions impulsives prises après un résultat défavorable ou un but dans le temps additionnel.',
    steps: [
      'Acceptez à l’avance qu’aucun pronostic sportif n’est garanti à 100 %, même avec des statistiques solides.',
      'Fixez une limite quotidienne de sélections et arrêtez immédiatement si votre objectif ou votre seuil de pause est atteint.',
      'Prenez au moins 24 heures de recul après une mauvaise série avant de reprendre l’analyse calmement.',
    ],
    practicalExample:
      'Doubler sa mise après un match perdu expose le capital à une baisse rapide ; conserver une unité fixe préserve la sérénité et la régularité.',
  },
];

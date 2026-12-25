# Page « Mon compte » pour l'administrateur — design court

## Intention
L'administrateur doit pouvoir changer lui-même, quand il veut, son numéro de
téléphone (identifiant de connexion) et son mot de passe, sans accès au serveur.

## Objectifs
- Une page « Mon compte » dans l'espace admin, ouverte depuis le bloc admin de la barre du haut.
- Modifier nom, téléphone et mot de passe du **compte connecté uniquement**.
- Mot de passe actuel obligatoire pour tout changement.
- La barre du haut affiche le vrai nom de l'admin (plus « Admin principal » en dur).

## Non-objectifs
- Pas de déconnexion des autres sessions après changement (choix validé ; ajout possible plus tard).
- Pas de « mot de passe oublié » (réinitialisation via pgAdmin, procédure documentée à part).
- Pas d'édition de son propre compte par un livreur.

## Anti-objectifs
- Aucune donnée existante modifiée hors la ligne `users` de l'admin ; l'id ne change pas.
- Un changement de numéro ne doit jamais faire recréer un admin par défaut (`admin123`) au redémarrage.

## Contraintes
- Les numéros sont normalisés (`PhoneNumberNormalizer`) avant comparaison et stockage.
- La session JWT est validée par `userId` : elle reste valable après changement de numéro.
- `ddl-auto: update` ; aucune colonne nouvelle n'est nécessaire.

## Approches considérées
- **A. Route dédiée `/api/account` + page « Mon compte » (choisie)** : sûre (mot de passe
  actuel exigé, ne touche que le compte connecté), un peu plus de code.
- B. Réutiliser le formulaire livreur sur `PUT /api/users/{id}` : peu de code, mais pas de
  vérification du mot de passe actuel et le formulaire force le rôle `DRIVER` (rétrograderait l'admin).
- C. Variables d'environnement + redémarrage : l'admin ne peut pas le faire seul.

## Design retenu
- **Backend**
  - `GET /api/account` : profil du compte connecté (id, nom, téléphone, rôle).
  - `PUT /api/account` : `{ name, phone, newPassword?, currentPassword }`.
    - 400 (message explicite) si mot de passe actuel faux, nom ou téléphone vide, nouveau mot de
      passe < 6 caractères, ou téléphone normalisé déjà pris par un autre compte (actif ou non).
      Jamais 401 : le frontend traduit 401 en « session expirée ».
    - Réservé au rôle ADMIN.
  - `AdminInitializer` : ne crée l'admin par défaut que s'il n'existe **aucun** compte ADMIN.
- **Frontend**
  - Nouvelle page `account` (« Mon compte ») ; le bloc admin de la barre du haut y mène, ainsi
    qu'une entrée du menu latéral (le bloc admin est masqué sur mobile).
  - Le nom affiché vient de la session ; il est mis à jour après enregistrement.
  - Message de succès / erreur ; champs mot de passe masqués avec bouton « Afficher ».

## Laissé au builder
- Noms exacts des classes/DTO, placement CSS, libellés secondaires.

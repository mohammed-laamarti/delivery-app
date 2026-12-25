# Page « Mon compte » admin — plan d'implémentation

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** L'admin connecté modifie lui-même son nom, son téléphone et son mot de passe, mot de passe actuel exigé.

**Architecture:** Route dédiée `/api/account` (GET/PUT) qui n'agit que sur le compte du jeton (`userId` des claims JWT), service `AccountService` séparé de `UserService`. Côté React, un composant `AccountPage` dans son propre fichier, branché comme nouvelle page `account` de `AdminApp`. `AdminInitializer` ne recrée l'admin par défaut que s'il n'existe aucun compte ADMIN.

**Tech Stack:** Spring Boot / Spring Security / JPA (Lombok), JUnit 5 + Mockito ; React 19 + TypeScript, Vitest + Testing Library (jsdom).

**Spec:** `docs/superpowers/specs/2026-12-25-admin-mon-compte-design.md`

## Global Constraints

- Aucune modification de schéma ni de données hors la ligne `users` de l'admin ; l'`id` ne change jamais.
- Téléphones toujours passés par `PhoneNumberNormalizer.normalize` avant comparaison et stockage.
- Erreurs métier = `IllegalArgumentException` (→ 400 `{ "message": … }` via `ApiExceptionHandler`). Jamais 401/403 pour une erreur de saisie.
- Messages exacts (français) :
  - `Mot de passe actuel incorrect.`
  - `Le nom est obligatoire.`
  - `Le téléphone est obligatoire.`
  - `Ce numéro est déjà utilisé par un autre compte.`
  - `Le nouveau mot de passe doit contenir au moins 6 caractères.`
  - succès frontend : `Vos informations ont été enregistrées.`
- Pas de déconnexion des autres sessions.
- **Ne pas committer** : l'utilisateur n'a pas demandé de commit et l'arbre de travail contient d'autres changements non liés (client-events). Laisser les fichiers modifiés.

## Review Focus

1. Admin qui garde son propre numéro (même numéro normalisé, son propre id) → ne doit pas être refusé comme « déjà utilisé ». (Task 2)
2. Nouveau numéro saisi dans un autre format (`+212 6 12 34 56 78`) identique à celui d'un livreur → refusé. (Task 2)
3. Numéro d'un livreur **désactivé** → refusé aussi (il pourrait être réactivé). (Task 2)
4. Mot de passe actuel faux → 400 avec message, la session reste ouverte côté frontend (pas de retour à l'écran de connexion). (Tasks 2 et 4)
5. Après changement de nom puis rechargement de la page → la barre du haut affiche le nouveau nom (sessionStorage mis à jour). (Task 5)

---

### Task 1: Ne plus recréer d'admin par défaut après un changement de numéro

**Files:**
- Modify: `delivery-backend/src/main/java/com/delivery/delivery_app/repository/UserRepository.java`
- Modify: `delivery-backend/src/main/java/com/delivery/delivery_app/security/AdminInitializer.java`
- Test (create): `delivery-backend/src/test/java/com/delivery/delivery_app/security/AdminInitializerTest.java`

**Interfaces:**
- Produces: `boolean existsByRole(Role role)` dans `UserRepository`.

- [ ] **Step 1: Write the failing tests** (Mockito, sans Spring ; appeler `new AdminInitializer().createInitialAdmin(repo, encoder, "0600000000", "admin123").run(null)`)
  - `doesNotCreateADefaultAdminWhenAnAdminAlreadyExistsUnderAnotherPhone` : `existsByRole(Role.ADMIN)` → `true` ; `verify(repo, never()).save(any())`.
  - `createsTheDefaultAdminOnAnEmptyDatabase` : `existsByRole(Role.ADMIN)` → `false`, `encoder.encode("admin123")` → `"hash"` ; capturer le `save` : phone `"0600000000"`, password `"hash"`, role `ADMIN`, active `true`, name `"Administrateur"`.
- [ ] **Step 2: Run, expect FAIL** — `cd delivery-backend && ./mvnw -q test -Dtest=AdminInitializerTest` → échec de compilation (`existsByRole` absent).
- [ ] **Step 3: Implement** — ajouter `existsByRole` ; dans `AdminInitializer`, remplacer la condition `findAllByPhone(normalizedPhone).isEmpty()` par `!repository.existsByRole(Role.ADMIN)`. La méthode bean `createInitialAdmin` doit être appelable depuis le test (visibilité package suffit, le test est dans `security`).
- [ ] **Step 4: Run, expect PASS** — même commande.

---

### Task 2: `AccountService` — lire et modifier le compte connecté

**Files:**
- Create: `delivery-backend/src/main/java/com/delivery/delivery_app/dto/AccountUpdateRequest.java`
- Create: `delivery-backend/src/main/java/com/delivery/delivery_app/service/AccountService.java`
- Test (create): `delivery-backend/src/test/java/com/delivery/delivery_app/service/AccountServiceTest.java`

**Interfaces:**
- Consumes: `UserRepository` (`findById`, `findAllByPhone`, `save`), `PasswordEncoder`, `UserDto` existant `(id, name, phone, role, active)`.
- Produces:
  - `public record AccountUpdateRequest(String name, String phone, String currentPassword, String newPassword)`
  - `@Service @Transactional public class AccountService(UserRepository, PasswordEncoder)`
    - `UserDto getProfile(Long userId)`
    - `UserDto update(Long userId, AccountUpdateRequest request)`

Règles de `update`, dans cet ordre (le mot de passe d'abord, pour qu'on ne puisse pas sonder les numéros sans le connaître) :
1. `currentPassword` null/vide ou `!encoder.matches(currentPassword, user.getPassword())` → `Mot de passe actuel incorrect.`
2. `name` null/blanc → `Le nom est obligatoire.` ; stocker `name.trim()`.
3. `phone` null/blanc → `Le téléphone est obligatoire.` ; normaliser.
4. `findAllByPhone(normalisé)` contient un compte d'id ≠ `userId` (actif ou non) → `Ce numéro est déjà utilisé par un autre compte.`
5. `newPassword` non vide et `length() < 6` → `Le nouveau mot de passe doit contenir au moins 6 caractères.` ; non vide et valide → `encoder.encode(newPassword)` ; vide/null → mot de passe inchangé.
6. Ne jamais toucher `role` ni `active`. Utilisateur introuvable → `IllegalArgumentException` (comme `UserService.getUser`).

- [ ] **Step 1: Write the failing tests** (style `AuthServiceTest` : mocks Mockito, admin `new UserEntity(1L, "Administrateur", "0600000000", "old-hash", Role.ADMIN, true)`)
  - `updatesNamePhoneAndPasswordWhenTheCurrentPasswordMatches` : requête `(" Karim ", "+212 6 11 22 33 44", "admin123", "nouveau1")`, `matches("admin123","old-hash")` → true, `findAllByPhone("0611223344")` → vide, `encode("nouveau1")` → `"new-hash"` ; résultat `name == "Karim"`, `phone == "0611223344"`, entité sauvée avec `"new-hash"`, rôle `ADMIN`, active `true`.
  - `keepsThePasswordWhenNoNewPasswordIsGiven` : `newPassword` `""` → entité sauvée avec `"old-hash"`, `encode` jamais appelé.
  - `acceptsKeepingItsOwnPhone` : `findAllByPhone("0600000000")` → `List.of(admin)` → pas d'exception.
  - `rejectsAPhoneUsedByAnotherAccountInAnyFormat` : téléphone `"+212 6 12 34 56 78"`, `findAllByPhone("0612345678")` → livreur id 5 → message `Ce numéro est déjà utilisé par un autre compte.`, `save` jamais appelé.
  - `rejectsAPhoneOfADisabledDriver` : idem avec livreur `active=false`.
  - `rejectsAWrongCurrentPasswordBeforeAnyOtherCheck` : `matches` → false, téléphone d'un autre compte → message `Mot de passe actuel incorrect.`, `findAllByPhone` jamais appelé.
  - `rejectsBlankNameBlankPhoneAndShortPassword` : trois `assertThrows` avec les trois messages exacts (`"  "`, `"  "`, `"12345"`).
  - `getProfileReturnsTheConnectedAccount` : `getProfile(1L).phone() == "0600000000"`.
- [ ] **Step 2: Run, expect FAIL** — `./mvnw -q test -Dtest=AccountServiceTest` → compilation échoue.
- [ ] **Step 3: Implement** `AccountUpdateRequest` et `AccountService` selon les règles ci-dessus.
- [ ] **Step 4: Run, expect PASS** — même commande.

---

### Task 3: `AccountController` — `GET/PUT /api/account`

**Files:**
- Create: `delivery-backend/src/main/java/com/delivery/delivery_app/controller/AccountController.java`
- Test (create): `delivery-backend/src/test/java/com/delivery/delivery_app/controller/AccountControllerTest.java`

**Interfaces:**
- Consumes: `AccountService.getProfile(Long)`, `AccountService.update(Long, AccountUpdateRequest)`.
- Produces: `@RestController @RequestMapping("/api/account") @PreAuthorize("hasRole('ADMIN')")`
  - `@GetMapping UserDto me(Authentication authentication)`
  - `@PutMapping UserDto update(@RequestBody AccountUpdateRequest request, Authentication authentication)`
  - `userId` = `((Claims) authentication.getDetails()).get("userId", Long.class)` (même procédé que `ClientEventController`), jamais le sujet/téléphone.

- [ ] **Step 1: Write the failing tests** (reprendre le helper `authentication(userId, role)` de `ClientEventControllerTest`)
  - `readsTheAccountOfTheTokenUserId` : `me(authentication(7L,"ADMIN"))` → `verify(service).getProfile(7L)`.
  - `updatesOnlyTheTokenUserId` : `update(req, authentication(7L,"ADMIN"))` → `verify(service).update(7L, req)`.
  - `isAnAdminOnlyAccountPath` : `@RequestMapping` value `{"/api/account"}` et `@PreAuthorize` de classe `"hasRole('ADMIN')"`.
- [ ] **Step 2: Run, expect FAIL** — `./mvnw -q test -Dtest=AccountControllerTest`.
- [ ] **Step 3: Implement** le contrôleur.
- [ ] **Step 4: Run all backend tests, expect PASS** — `./mvnw -q test` (inclut `DeliveryAppApplicationTests`, qui vérifie que le contexte démarre avec le nouveau bean).

---

### Task 4: Frontend — appels API et composant `AccountPage`

**Files:**
- Modify: `delivery-frontend/src/api/client.ts` (près de `updateDriver`)
- Create: `delivery-frontend/src/components/AccountPage.tsx`
- Test (create): `delivery-frontend/tests/account-page.test.tsx`

**Interfaces:**
- Produces (dans `client.ts`) :
  - `export type AccountProfile = { id: number; name: string; phone: string; role: 'ADMIN' | 'DRIVER'; active: boolean }`
  - `export async function fetchMyAccount(): Promise<AccountProfile>` → `GET /api/account`
  - `export async function updateMyAccount(input: { name: string; phone: string; currentPassword: string; newPassword: string }): Promise<AccountProfile>` → `PUT /api/account`, corps JSON = `input`
- Produces (composant) : `export function AccountPage({ onSaved }: { onSaved: (profile: AccountProfile) => void })`

Comportement de `AccountPage` :
- Au montage, `fetchMyAccount()` pré-remplit Nom et Téléphone ; pendant le chargement `Chargement du compte...` ; en erreur, message `errorMessage(error)` dans `role="alert"`.
- Formulaire `panel driver-form` réutilisant les classes existantes (`form-grid`, `password-field`, `password-visibility`, `form-actions`, `primary-button`) ; labels : `Nom complet`, `Téléphone`, `Nouveau mot de passe` (placeholder `Laisser vide pour conserver`, `autoComplete="new-password"`, `minLength={6}`), `Mot de passe actuel` (`required`, `autoComplete="current-password"`).
- Envoi : bouton désactivé + `Enregistrement...` ; succès → vide les deux champs mot de passe, affiche `Vos informations ont été enregistrées.`, met à jour Nom/Téléphone avec la réponse, appelle `onSaved(profile)` ; échec → `errorMessage(error)` dans `role="alert"`, champs conservés.

- [ ] **Step 1: Write the failing tests** (`vi.mock('../src/api/client', …)` sur `fetchMyAccount`/`updateMyAccount`, comme `recovery-ui.test.tsx`)
  - `prefills the form with the connected account` : profil `{ id: 1, name: 'Administrateur', phone: '0600000000', role: 'ADMIN', active: true }` → `screen.findByDisplayValue('0600000000')`.
  - `sends the new phone, the new password and the current password` : saisir téléphone `0611223344`, nouveau `nouveau1`, actuel `admin123`, cliquer `Enregistrer` → `updateMyAccount` appelé avec `{ name: 'Administrateur', phone: '0611223344', currentPassword: 'admin123', newPassword: 'nouveau1' }` ; puis texte `Vos informations ont été enregistrées.`, `onSaved` appelé avec la réponse, champs mot de passe vides.
  - `shows the server message and keeps the form when the current password is wrong` : `updateMyAccount` rejette `new ApiError('Mot de passe actuel incorrect.', 400)` → alerte avec ce texte, `onSaved` jamais appelé, champ téléphone conserve la saisie.
- [ ] **Step 2: Run, expect FAIL** — `cd delivery-frontend && npx vitest run tests/account-page.test.tsx`.
- [ ] **Step 3: Implement** les deux fonctions et le composant.
- [ ] **Step 4: Run, expect PASS** — même commande.

---

### Task 5: Frontend — brancher la page dans l'espace admin

**Files:**
- Modify: `delivery-frontend/src/types.ts:1` (type `Page`)
- Modify: `delivery-frontend/src/components/Sidebar.tsx`
- Modify: `delivery-frontend/src/components/Topbar.tsx`
- Modify: `delivery-frontend/src/App.tsx` (`pageTitles` l.24, `AdminApp` l.779, `pageContent` l.871, rendu `Topbar` l.873, `App` l.876-889)
- Modify: `delivery-frontend/src/App.css` (style bouton du bloc admin)
- Test: ajouter à `delivery-frontend/tests/account-page.test.tsx`

**Interfaces:**
- Consumes: `AccountPage`, `AccountProfile` (Task 4) ; `saveAuth`, `AuthUser` de `src/auth.ts`.
- Produces:
  - `Page` gagne `'account'` ; `pageTitles.account = 'Mon compte'`.
  - Sidebar : entrée `{ page: 'account', label: 'Mon compte', icon: '⚙' }` en dernière position.
  - `TopbarProps` gagne `adminName: string; onOpenAccount: () => void` ; l'avatar affiche les initiales de `adminName` (2 lettres max, majuscules), `<strong>` affiche `adminName` ; l'avatar + le nom deviennent un `<button type="button" aria-label="Mon compte">` qui appelle `onOpenAccount`.
  - `AdminApp` gagne `adminName: string; onAccountUpdated: (name: string) => void` ; `activePage === 'account'` → `<AccountPage onSaved={(profile) => onAccountUpdated(profile.name)} />`.
  - Dans `App` : `onAccountUpdated={(name) => { const next = { ...auth, name }; saveAuth(next); setAuth(next) }}` et `adminName={auth.name}`.

- [ ] **Step 1: Write the failing tests**
  - `opens the account page from the top bar` : `render(<Topbar … adminName="Karim Admin" onOpenAccount={spy} />)` → texte `Karim Admin`, initiales `KA`, clic sur `getByRole('button', { name: 'Mon compte' })` → `spy` appelé.
  - `keeps the new admin name after a reload` : `saveAuth({ userId: 1, name: 'Administrateur', role: 'ADMIN', token: 't' })`, mocks `fetchDashboardData` (comme `recovery-ui.test.tsx`), `fetchMyAccount`, `updateMyAccount` → `{ …, name: 'Karim' }` ; `render(<App />)`, ouvrir `Mon compte`, saisir mot de passe actuel, enregistrer → la barre du haut affiche `Karim` et `JSON.parse(sessionStorage.getItem('delivery-auth')!).name === 'Karim'`.
- [ ] **Step 2: Run, expect FAIL** — `npx vitest run tests/account-page.test.tsx`.
- [ ] **Step 3: Implement** le branchement ci-dessus. Le bouton du bloc admin ne doit pas changer la mise en page existante : fond transparent, sans bordure, `display:flex; align-items:center; gap:10px`, curseur pointeur.
- [ ] **Step 4: Run full frontend checks, expect PASS** — `npm test && npm run lint && npm run build` (sortie sans erreur ; `tsc -b` doit accepter `Record<Page, string>` avec la nouvelle clé).

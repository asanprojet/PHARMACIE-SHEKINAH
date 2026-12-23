# Guide de Mise en Production — Site 1 (Windows 10)

Ce dossier contient trois scripts prêts à l’emploi pour installer, démarrer et sauvegarder **SHEKINAH PHARMA** sur votre PC Windows 10 servant de serveur local pour le premier site.

## Contenu
- `install-site1.bat` : vérifie Node.js 22+, crée `.env`, installe les dépendances, pousse le schéma PostgreSQL, compile l’application et ouvre le port **3000** sur le réseau privé.
- `start-production.bat` : lance le serveur en mode production (`NODE_ENV=production node server.ts`) avec redémarrage automatique après un arrêt imprévu.
- `backup-postgres.bat` : sauvegarde toute la base PostgreSQL dans le dossier `backups\` et supprime automatiquement les fichiers de plus de 30 jours.

## Étapes de mise en service
1. Installez **Node.js 22 LTS**, **PostgreSQL 16** (créez la base `shekinah_pharma`), puis **Chrome** ou **Edge**.
2. Désactivez la **mise en veille** de Windows 10 sur secteur et attribuez une **adresse IP locale fixe** au PC (ex. `192.168.1.50`).
3. Double-cliquez sur `windows\install-site1.bat` :
   - Au premier lancement, il crée `.env`. Ouvrez `.env` et remplissez `SQL_PASSWORD`, `ERP_ADMIN_PASSCODE` et `LOCAL_AUTH_SECRET` (minimum 32 caractères aléatoires).
   - Relancez ensuite `windows\install-site1.bat` (de préférence en clic droit → *Exécuter en tant qu’administrateur* pour ouvrir le port 3000 dans le pare-feu).
4. Double-cliquez sur `windows\start-production.bat`.
5. Sur le PC serveur, ouvrez **`http://localhost:3000`** (utilisez `localhost` pour l’appairage Google initial).
   Les autres postes de la pharmacie se connectent à **`http://IP_DU_PC:3000`**.

## Automatisation recommandée (Planificateur de tâches Windows)
1. **Démarrage automatique du serveur** : créez une tâche déclenchée *Au démarrage de l’ordinateur* qui exécute `windows\start-production.bat` (cochez *Exécuter avec les autorisations les plus élevées*).
2. **Sauvegarde quotidienne** : créez une tâche déclenchée *Chaque jour à 22h00* qui exécute `windows\backup-postgres.bat` (copiez régulièrement le dossier `backups\` sur une clé USB ou un disque externe).

## Vérification finale dans l’application
- Connectez le **compte Google du site 1** et vérifiez la liste des e-mails Admin/Architecte autorisés.
- Dans **Licence & Accès → Créer une Licence**, attribuez la licence de l’organisation (durée limitée ou **Licence à vie**).
- Dans **Paramètres → Réinitialisation & États**, cliquez sur **Vérifier l’état de production**, capturez un **premier État X** et téléchargez une **sauvegarde JSON externe**.

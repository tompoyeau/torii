; Crochets ajoutés au modèle d'installeur NSIS de Tauri (`bundle.windows.nsis.installerHooks`).
;
; Le désinstalleur de Tauri retire déjà le programme, les raccourcis, l'entrée de
; démarrage automatique et la ligne de « Applications installées ». Les données (comptes
; des launchers connectés, réglages, caches, profil WebView2 : plusieurs centaines de Mo)
; ne partent que si la case « Supprimer les données de l'application » est cochée, et elle
; ne l'est pas par défaut. On pose donc la question en clair quand elle ne l'est pas.
;
; Jamais pendant une mise à jour (/UPDATE) : l'auto-updater désinstalle l'ancienne version
; avant d'installer la nouvelle, les données doivent survivre. Jamais non plus en mode
; passif (/P) ni silencieux (/S) : sans personne pour répondre, on garde les données.
;
; $DeleteAppDataCheckboxState, $UpdateMode et $PassiveMode sont des variables du modèle
; de Tauri : ce fichier est inclus avant leur déclaration, mais une macro n'est développée
; qu'à son point d'insertion, dans la section de désinstallation, où elles existent.

; ── Changement d'éditeur (0.30 → suivantes) ─────────────────────────────────────────
;
; Jusqu'à la 0.30, l'identifiant était com.tompo.ludo et l'éditeur, que Tauri en déduisait,
; « tompo ». Le modèle range le dossier d'installation sous Software\<éditeur>\<produit> :
; la clé est donc passée de Software\tompo\Torii à Software\Torii\Torii.
;
; 🔑 L'enjeu n'est pas cosmétique. Lors d'une mise à niveau manuelle, le choix par défaut
; est « désinstaller avant d'installer », et le modèle passe au désinstalleur le dossier lu
; dans CETTE clé (_?=). Vide, le désinstalleur partait sans savoir quel dossier vider. On
; reprend donc l'ancienne valeur dès l'ouverture de la fenêtre, avant la page qui s'en sert.
;
; Ce fichier est inclus avant les !define du modèle : la nouvelle clé est écrite en clair ici,
; et NSIS_HOOK_POSTINSTALL vérifie à la compilation qu'elle n'a pas divergé.
!define TORII_ANCIENNE_CLE "Software\tompo\Torii"
!define TORII_CLE "Software\Torii\Torii"
!define TORII_ANCIEN_BUNDLEID "com.tompo.ludo"

!define MUI_CUSTOMFUNCTION_GUIINIT ToriiReprendreAncienneCle
Function ToriiReprendreAncienneCle
  ReadRegStr $0 SHCTX "${TORII_CLE}" ""
  ${If} $0 == ""
    ReadRegStr $0 SHCTX "${TORII_ANCIENNE_CLE}" ""
    ${If} $0 != ""
      WriteRegStr SHCTX "${TORII_CLE}" "" $0
    ${EndIf}
  ${EndIf}
FunctionEnd

; La langue de l'installation, que le désinstalleur relit (MUI_UNGETLANGUAGE). Le modèle de
; Tauri ne l'enregistre jamais (MUI_LANGDLL_SAVELANGUAGE n'y est pas appelé) : avec deux
; langues, le désinstalleur ouvrait alors un sélecteur « Installer Language », et une
; ancienne valeur (1033, d'avant le français) l'aurait gardé en anglais. Réécrite à chaque
; installation et mise à jour, avec la langue que NSIS a prise sur celle de Windows.
!macro NSIS_HOOK_POSTINSTALL
  WriteRegStr HKCU "${MANUPRODUCTKEY}" "Installer Language" $LANGUAGE

  ; Garde-fou de compilation : si l'éditeur ou le nom changent, TORII_CLE doit suivre.
  ; (La variante d'essai, « Torii Essai », a sa propre clé et n'a pas d'ancienne
  ; installation à reprendre.)
  !if "${PRODUCTNAME}" == "Torii"
    !if "${MANUPRODUCTKEY}" != "${TORII_CLE}"
      !error "TORII_CLE (hooks.nsh) ne correspond plus à MANUPRODUCTKEY"
    !endif
  !endif

  ; L'ancienne clé a servi (ToriiReprendreAncienneCle) : elle part, et « tompo » avec elle
  ; s'il ne contient plus rien. Jamais depuis la variante d'essai : ce sont les clés de la
  ; vraie installation.
  !if "${PRODUCTNAME}" == "Torii"
    DeleteRegKey HKCU "${TORII_ANCIENNE_CLE}"
    DeleteRegKey /ifempty HKCU "Software\tompo"
  !endif
!macroend

!macro NSIS_HOOK_PREUNINSTALL
  ${If} $UpdateMode <> 1
  ${AndIf} $PassiveMode <> 1
  ${AndIf} $DeleteAppDataCheckboxState <> 1
    ${If} $LANGUAGE = 1036
      MessageBox MB_YESNO|MB_ICONQUESTION|MB_DEFBUTTON2 \
        "Supprimer aussi tes données Torii ?$\r$\n$\r$\nTes comptes de launchers connectés, tes réglages, tes favoris et les caches seront effacés de ce PC. Ton compte Torii en ligne n'est pas touché.$\r$\n$\r$\nRéponds Non pour les garder en vue d'une réinstallation." \
        /SD IDNO IDNO torii_garder_donnees
    ${Else}
      MessageBox MB_YESNO|MB_ICONQUESTION|MB_DEFBUTTON2 \
        "Also delete your Torii data?$\r$\n$\r$\nYour connected launcher accounts, settings, favorites and caches will be erased from this PC. Your online Torii account is not affected.$\r$\n$\r$\nAnswer No to keep them for a reinstall." \
        /SD IDNO IDNO torii_garder_donnees
    ${EndIf}
    StrCpy $DeleteAppDataCheckboxState 1
    torii_garder_donnees:
  ${EndIf}
!macroend

; Ce que le nettoyage de Tauri oublie quand les données partent : les réglages de
; notifications que Windows a enregistrés pour l'application.
!macro NSIS_HOOK_POSTUNINSTALL
  ${If} $UpdateMode <> 1
  ${AndIf} $DeleteAppDataCheckboxState = 1
    DeleteRegKey HKCU "Software\Microsoft\Windows\CurrentVersion\Notifications\Settings\${BUNDLEID}"
    ; Restes de l'ancien identifiant : ses réglages de notifications, et ses dossiers si le
    ; déménagement du premier démarrage n'a pas pu se faire (src-tauri/src/demenagement.rs).
    ; Jamais depuis la variante d'essai : ce seraient les données de la vraie installation.
    !if "${PRODUCTNAME}" == "Torii"
      DeleteRegKey HKCU "Software\Microsoft\Windows\CurrentVersion\Notifications\Settings\${TORII_ANCIEN_BUNDLEID}"
      RmDir /r "$APPDATA\${TORII_ANCIEN_BUNDLEID}"
      RmDir /r "$LOCALAPPDATA\${TORII_ANCIEN_BUNDLEID}"
    !endif
  ${EndIf}
!macroend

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

; La langue de l'installation, que le désinstalleur relit (MUI_UNGETLANGUAGE). Le modèle de
; Tauri ne l'enregistre jamais (MUI_LANGDLL_SAVELANGUAGE n'y est pas appelé) : avec deux
; langues, le désinstalleur ouvrait alors un sélecteur « Installer Language », et une
; ancienne valeur (1033, d'avant le français) l'aurait gardé en anglais. Réécrite à chaque
; installation et mise à jour, avec la langue que NSIS a prise sur celle de Windows.
!macro NSIS_HOOK_POSTINSTALL
  WriteRegStr HKCU "${MANUPRODUCTKEY}" "Installer Language" $LANGUAGE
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
  ${EndIf}
!macroend

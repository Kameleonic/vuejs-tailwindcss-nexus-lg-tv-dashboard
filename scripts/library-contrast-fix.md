# Library simulator contrast fix

In `apps/dashboard/src/styles.css`, the `.library-item` buttons inherit a light native background in webOS TV 22 simulator, making muted text low contrast. Add an explicit dark or transparent background and a visible hover/focus treatment consistent with existing styles. Keep selected styling. Edit only this CSS file. Do not run tests, builds, commands or access the network. Return what changed.

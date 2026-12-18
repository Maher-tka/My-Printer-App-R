export const stickerSheetMessages: Record<string, { fr: string; ar: string }> = {
  'Needs review': { fr: 'À vérifier', ar: 'يحتاج إلى مراجعة' },
  'Review cut': { fr: 'Vérifier la découpe', ar: 'مراجعة القص' },
  'Use this cut': { fr: 'Utiliser cette découpe', ar: 'استخدام هذا المسار' },
  'Split into {count} stickers': {
    fr: 'Séparer en {count} autocollants',
    ar: 'فصل الصورة إلى {count} ملصقات'
  },
  'Split into circles': { fr: 'Séparer en cercles', ar: 'فصل الملصقات إلى دوائر' },
  'Circle fitted automatically': {
    fr: 'Cercle ajusté automatiquement',
    ar: 'تمت ملاءمة الدائرة تلقائيًا'
  },
  'Separate foreground regions found.': {
    fr: 'Plusieurs zones distinctes ont été détectées.',
    ar: 'تم اكتشاف عدة مناطق منفصلة.'
  },
  'The cut offset joins separate regions.': {
    fr: 'Le décalage de découpe relie des zones distinctes.',
    ar: 'تؤدي إزاحة القص إلى دمج مناطق منفصلة.'
  },
  'The cut shape crosses the artwork.': {
    fr: 'La forme de découpe traverse le visuel.',
    ar: 'يتقاطع شكل القص مع التصميم.'
  },
  'Cut shape': { fr: 'Forme de découpe', ar: 'شكل القص' },
  'Auto contour': { fr: 'Contour automatique', ar: 'محيط تلقائي' },
  Oval: { fr: 'Ovale', ar: 'بيضاوي' },
  'Cut size': { fr: 'Dimensions de découpe', ar: 'مقاس القص' },
  'Keep pixels': { fr: 'Conserver des pixels', ar: 'إبقاء البكسلات' },
  'Remove pixels': { fr: 'Effacer des pixels', ar: 'إزالة البكسلات' },
  'Undo mask edit': { fr: 'Annuler la retouche du masque', ar: 'التراجع عن تعديل القناع' },
  'Separate sticker sheets before adding white contours.': {
    fr: 'Séparez les planches en autocollants avant d’ajouter des contours blancs.',
    ar: 'افصل أوراق الملصقات إلى ملصقات قبل إضافة الإطارات البيضاء.'
  },
  'Sticker widths are preserved. Changing artwork width applies it to all unsent stickers.': {
    fr: 'Les largeurs des autocollants sont conservées. Modifier la largeur du visuel l’applique à tous les autocollants non envoyés.',
    ar: 'تُحفظ عروض الملصقات. تغيير عرض التصميم يطبقه على جميع الملصقات غير المرسلة.'
  },
  'PNG white contour': { fr: 'Contour blanc PNG', ar: 'إطار أبيض لصورة PNG' },
  'Send to Cutter': { fr: 'Envoyer à la découpe', ar: 'إرسال إلى أداة القص' },
  'Import PNG images': { fr: 'Importer des images PNG', ar: 'استيراد صور PNG' },
  'Update contours': { fr: 'Actualiser les contours', ar: 'تحديث الإطارات' },
  'White border (mm)': { fr: 'Bord blanc (mm)', ar: 'الإطار الأبيض (مم)' },
  'Cut safety inset (mm)': { fr: 'Retrait de sécurité (mm)', ar: 'هامش أمان القص للداخل (مم)' },
  'White border and cut preview': {
    fr: 'Aperçu du bord blanc et de la découpe',
    ar: 'معاينة الإطار الأبيض وخط القص'
  },
  'Preparing contours': { fr: 'Préparation des contours', ar: 'تجهيز الإطارات' },
  'Import transparent PNG images to create white contours.': {
    fr: 'Importez des images PNG transparentes pour créer des contours blancs.',
    ar: 'استورد صور PNG بخلفية شفافة لإنشاء إطارات بيضاء.'
  },
  'The cut line stays inside the white border, leaving white bleed outside the cut to absorb alignment errors.':
    {
      fr: 'La ligne de découpe reste à l’intérieur du bord blanc. Le blanc au-delà de la découpe compense les erreurs d’alignement.',
      ar: 'يبقى خط القص داخل الإطار الأبيض، مع امتداد أبيض خارج القص لتعويض أخطاء المحاذاة.'
    },
  'Review the white border and pink cut lines before sending to Cutter.': {
    fr: 'Vérifiez le bord blanc et les lignes roses avant l’envoi au module de découpe.',
    ar: 'راجع الإطار الأبيض وخطوط القص الوردية قبل الإرسال إلى أداة القص.'
  },
  'Settings changed. Update contours before sending to Cutter.': {
    fr: 'Réglages modifiés. Actualisez les contours avant l’envoi au module de découpe.',
    ar: 'تغيرت الإعدادات. حدّث الإطارات قبل الإرسال إلى أداة القص.'
  },
  'Contours sent to Cutter.': {
    fr: 'Contours envoyés au module de découpe.',
    ar: 'تم إرسال الإطارات إلى أداة القص.'
  },
  'Contour preparation stopped.': {
    fr: 'Préparation des contours arrêtée.',
    ar: 'توقف تجهيز الإطارات.'
  },
  'Import up to 100 PNG images at a time.': {
    fr: 'Importez jusqu’à 100 images PNG à la fois.',
    ar: 'استورد حتى 100 صورة PNG في المرة الواحدة.'
  },
  'Disconnected artwork may create multiple cut contours. Review the pink lines.': {
    fr: 'Les parties séparées peuvent créer plusieurs contours de découpe. Vérifiez les lignes roses.',
    ar: 'قد تُنشئ أجزاء التصميم المنفصلة عدة مسارات قص. راجع الخطوط الوردية.'
  },
  'Keep at least 0.2 mm inside the white edge and 0.2 mm outside the artwork.': {
    fr: 'Conservez au moins 0,2 mm à l’intérieur du bord blanc et 0,2 mm à l’extérieur du visuel.',
    ar: 'اترك 0.2 مم على الأقل داخل الحافة البيضاء و0.2 مم خارج التصميم.'
  },
  'Invalid PNG contour dimensions.': {
    fr: 'Dimensions du contour PNG non valides.',
    ar: 'أبعاد إطار PNG غير صالحة.'
  },
  'The PNG has no usable visible artwork.': {
    fr: 'Le PNG ne contient aucun visuel visible exploitable.',
    ar: 'لا تحتوي صورة PNG على تصميم مرئي صالح.'
  },
  'Choose a PNG file smaller than 65 MB.': {
    fr: 'Choisissez un fichier PNG de moins de 65 Mo.',
    ar: 'اختر ملف PNG أصغر من 65 ميغابايت.'
  },
  'Choose a valid PNG file.': {
    fr: 'Choisissez un fichier PNG valide.',
    ar: 'اختر ملف PNG صالحًا.'
  },
  'The bordered PNG exceeds 24 megapixels. Use a smaller image.': {
    fr: 'Le PNG avec bord dépasse 24 mégapixels. Utilisez une image plus petite.',
    ar: 'تتجاوز صورة PNG مع الإطار 24 ميغابكسل. استخدم صورة أصغر.'
  },
  'This PNG has no transparent background. Remove its background in AI Sticker Maker first.': {
    fr: 'Ce PNG n’a pas de fond transparent. Retirez d’abord son fond dans AI Sticker Maker.',
    ar: 'لا تحتوي صورة PNG هذه على خلفية شفافة. أزل خلفيتها أولًا في صانع الملصقات بالذكاء الاصطناعي.'
  },
  'The bordered artwork exceeds 200 MB. Use fewer or smaller PNG images.': {
    fr: 'Les visuels avec bord dépassent 200 Mo. Utilisez moins d’images PNG ou des images plus petites.',
    ar: 'تتجاوز التصاميم ذات الإطارات 200 ميغابايت. استخدم صور PNG أقل أو أصغر.'
  },
  'Split vertically': { fr: 'Diviser verticalement', ar: 'تقسيم عمودي' },
  'Split horizontally': { fr: 'Diviser horizontalement', ar: 'تقسيم أفقي' },
  'Exclude neighboring artwork': {
    fr: 'Exclure les visuels voisins',
    ar: 'استبعاد التصاميم المجاورة'
  },
  'Isolation is available for detected selections.': {
    fr: 'L’isolation est disponible pour les sélections détectées.',
    ar: 'العزل متاح للتحديدات المكتشفة تلقائيًا.'
  },
  'Prepared sticker preview': { fr: 'Aperçu de l’autocollant préparé', ar: 'معاينة الملصق المجهز' },
  'Preparing preview…': { fr: 'Préparation de l’aperçu…', ar: 'جارٍ تجهيز المعاينة…' },
  'The selected artwork is no longer available. Adjust the crop or disable isolation.': {
    fr: 'Le visuel sélectionné n’est plus disponible. Ajustez le recadrage ou désactivez l’isolation.',
    ar: 'لم يعد التصميم المحدد متاحًا. عدّل القص أو أوقف العزل.'
  },
  'The separated artwork exceeds 200 MB. Use fewer or smaller selections.': {
    fr: 'Les visuels séparés dépassent 200 Mo. Réduisez le nombre ou la taille des sélections.',
    ar: 'تتجاوز التصاميم المفصولة 200 ميغابايت. استخدم تحديدات أقل أو أصغر.'
  },
  'Apply cut settings': { fr: 'Appliquer les réglages de découpe', ar: 'تطبيق إعدادات القص' },
  'All unsent stickers': {
    fr: 'Tous les non-envoyés',
    ar: 'جميع الملصقات غير المرسلة'
  },
  'Cut settings apply to the selected sticker.': {
    fr: 'Les réglages de découpe s’appliquent à l’autocollant sélectionné.',
    ar: 'تُطبّق إعدادات القص على الملصق المحدد.'
  },
  'Changing the crop replaces this sticker’s mask edits.': {
    fr: 'Modifier le recadrage remplace les retouches de masque de cet autocollant.',
    ar: 'يؤدي تغيير القص إلى استبدال تعديلات قناع هذا الملصق.'
  },
  'Invalid sticker selection.': {
    fr: 'Sélection d’autocollant invalide.',
    ar: 'تحديد الملصق غير صالح.'
  },
  'Choose between 1 and 500 sticker selections.': {
    fr: 'Choisissez entre 1 et 500 sélections.',
    ar: 'اختر بين تحديد واحد و500 تحديد للملصقات.'
  },
  'Import sticker sheet': { fr: 'Importer une planche', ar: 'استيراد ورقة ملصقات' },
  'Review image stickers': { fr: 'Vérifier les autocollants', ar: 'مراجعة ملصقات الصورة' },
  'Sticker selections': { fr: 'Sélections d’autocollants', ar: 'تحديدات الملصقات' },
  'Sticker sheet selections': { fr: 'Sélections sur la planche', ar: 'تحديدات ورقة الملصقات' },
  Sticker: { fr: 'Autocollant', ar: 'ملصق' },
  'Add sticker selection': { fr: 'Ajouter une sélection', ar: 'إضافة تحديد ملصق' },
  'Merge selected parts': { fr: 'Fusionner les parties', ar: 'دمج الأجزاء المحددة' },
  'Select for merge': { fr: 'Sélectionner pour fusionner', ar: 'تحديد للدمج' },
  'Delete selection': { fr: 'Supprimer la sélection', ar: 'حذف التحديد' },
  'Original sticker crop': { fr: 'Recadrage original', ar: 'قص الملصق الأصلي' },
  'Left (px)': { fr: 'Gauche (px)', ar: 'اليسار (بكسل)' },
  'Top (px)': { fr: 'Haut (px)', ar: 'الأعلى (بكسل)' },
  'Width (px)': { fr: 'Largeur (px)', ar: 'العرض (بكسل)' },
  'Height (px)': { fr: 'Hauteur (px)', ar: 'الارتفاع (بكسل)' },
  'Remove background for this sticker': {
    fr: 'Retirer le fond de cet autocollant',
    ar: 'إزالة خلفية هذا الملصق'
  },
  'Original pixels are kept. Use Restore in Mask view after opening the stickers.': {
    fr: 'Les pixels d’origine sont conservés. Utilisez Restaurer dans la vue Masque après ouverture.',
    ar: 'تُحفظ وحدات البكسل الأصلية. استخدم استعادة في عرض القناع بعد فتح الملصقات.'
  },
  'Add a selection around each sticker.': {
    fr: 'Ajoutez une sélection autour de chaque autocollant.',
    ar: 'أضف تحديدًا حول كل ملصق.'
  },
  'Automatic selection failed. Add a selection around each sticker.': {
    fr: 'La sélection automatique a échoué. Sélectionnez chaque autocollant manuellement.',
    ar: 'تعذر التحديد التلقائي. أضف تحديدًا حول كل ملصق.'
  },
  'Preparing stickers…': { fr: 'Préparation des autocollants…', ar: 'جارٍ تجهيز الملصقات…' },
  'Open stickers': { fr: 'Ouvrir les autocollants', ar: 'فتح الملصقات' },
  'Adjust sticker crop': { fr: 'Ajuster le recadrage', ar: 'تعديل قص الملصق' },
  'Restore original artwork': { fr: 'Restaurer le visuel original', ar: 'استعادة التصميم الأصلي' },
  'Sticker preparation canceled.': {
    fr: 'Préparation des autocollants annulée.',
    ar: 'تم إلغاء تجهيز الملصقات.'
  },
  'Select a sticker to edit its own crop, mask, size, and copies.': {
    fr: 'Sélectionnez un autocollant pour modifier son recadrage, son masque, sa taille et ses copies.',
    ar: 'اختر ملصقًا لتعديل قصه وقناعه وحجمه وعدد نسخه بشكل مستقل.'
  },
  Automatic: { fr: 'Automatique', ar: 'تلقائي' },
  'The separated vector artwork exceeds 200 MB. Import fewer groups at a time.': {
    fr: 'Les vecteurs séparés dépassent 200 Mo. Importez moins de groupes à la fois.',
    ar: 'تتجاوز التصاميم المتجهة المفصولة 200 ميغابايت. استورد مجموعات أقل في المرة الواحدة.'
  },
  'Import up to 500 stickers or pages at a time.': {
    fr: 'Importez jusqu’à 500 autocollants ou pages à la fois.',
    ar: 'استورد حتى 500 ملصق أو صفحة في المرة الواحدة.'
  },
  'Export format': { fr: 'Format d’export', ar: 'صيغة التصدير' },
  'Process all': { fr: 'Tout traiter', ar: 'معالجة الكل' },
  'Processing…': { fr: 'Traitement…', ar: 'جارٍ المعالجة…' },
  Grid: { fr: 'Grille', ar: 'شبكة' },
  Rows: { fr: 'Lignes', ar: 'صفوف' },
  Columns: { fr: 'Colonnes', ar: 'أعمدة' },
  'AI and PDF exports preserve vectors. Image exports retain their original pixels.': {
    fr: 'Les exports AI et PDF conservent les vecteurs. Les images gardent leurs pixels d’origine.',
    ar: 'تحافظ صادرات AI وPDF على المتجهات. وتحتفظ الصور بوحدات البكسل الأصلية.'
  },
  'SVG export requires unedited vector stickers from AI.': {
    fr: 'L’export SVG nécessite des autocollants vectoriels AI sans retouche de masque.',
    ar: 'يتطلب تصدير SVG ملصقات متجهة من AI دون تعديل القناع.'
  },
  'Import mode': { fr: 'Mode d’import', ar: 'وضع الاستيراد' },
  'Individual artwork': { fr: 'Visuels individuels', ar: 'تصاميم منفردة' },
  'Sticker sheets': { fr: 'Planches d’autocollants', ar: 'أوراق الملصقات' },
  'Sticker sheet': { fr: 'Planche d’autocollants', ar: 'ورقة ملصقات' },
  'Separate stickers': { fr: 'Séparer les autocollants', ar: 'فصل الملصقات' },
  'Separation mode': { fr: 'Mode de séparation', ar: 'وضع الفصل' },
  'Join nearby parts (%)': {
    fr: 'Regrouper les parties proches (%)',
    ar: 'دمج الأجزاء المتقاربة (%)'
  },
  'Crop padding (%)': { fr: 'Marge de recadrage (%)', ar: 'هامش القص (%)' },
  'Separate all sheets': { fr: 'Séparer toutes les planches', ar: 'فصل جميع الأوراق' },
  'Separate selected': { fr: 'Séparer la sélection', ar: 'فصل المحدد' },
  'Remove sheet background': { fr: 'Retirer le fond de la planche', ar: 'إزالة خلفية الورقة' },
  'Export stickers': { fr: 'Exporter les autocollants', ar: 'تصدير الملصقات' },
  'Export scope': { fr: 'Éléments à exporter', ar: 'نطاق التصدير' },
  'All stickers': { fr: 'Tous les autocollants', ar: 'جميع الملصقات' },
  'Selected sticker': { fr: 'Autocollant sélectionné', ar: 'الملصق المحدد' },
  'Exporting stickers…': { fr: 'Export des autocollants…', ar: 'جارٍ تصدير الملصقات…' },
  'Stickers exported:': { fr: 'Autocollants exportés :', ar: 'الملصقات المصدّرة:' },
  'Stickers separated:': { fr: 'Autocollants séparés :', ar: 'الملصقات المفصولة:' },
  'Artwork added:': { fr: 'Visuels ajoutés :', ar: 'التصاميم المضافة:' },
  'Review crops before processing or exporting.': {
    fr: 'Vérifiez le recadrage avant le traitement ou l’export.',
    ar: 'راجع القص قبل المعالجة أو التصدير.'
  },
  'Sticker export canceled.': {
    fr: 'Export des autocollants annulé.',
    ar: 'تم إلغاء تصدير الملصقات.'
  },
  'Could not choose an output folder.': {
    fr: 'Impossible de choisir un dossier de sortie.',
    ar: 'تعذر اختيار مجلد الإخراج.'
  },
  'Could not export stickers.': {
    fr: 'Impossible d’exporter les autocollants.',
    ar: 'تعذر تصدير الملصقات.'
  },
  'Add AI, PDF, PNG, JPG, or WebP artwork.': {
    fr: 'Ajoutez des visuels AI, PDF, PNG, JPG ou WebP.',
    ar: 'أضف تصاميم AI أو PDF أو PNG أو JPG أو WebP.'
  },
  'Drop AI, PDF, or images here, or choose Import artwork.': {
    fr: 'Déposez des fichiers AI, PDF ou images ici, ou choisissez Importer un visuel.',
    ar: 'أفلت ملفات AI أو PDF أو صورًا هنا، أو اختر استيراد تصميم.'
  },
  'or click to browse AI, PDF, PNG, JPG, and WebP artwork': {
    fr: 'ou cliquez pour parcourir les visuels AI, PDF, PNG, JPG et WebP',
    ar: 'أو انقر لاختيار تصاميم AI أو PDF أو PNG أو JPG أو WebP'
  },
  'PDF exports contain rendered artwork at the selected size.': {
    fr: 'Les PDF contiennent le visuel rasterisé au format choisi.',
    ar: 'تحتوي ملفات PDF على التصميم كصورة بالحجم المحدد.'
  },
  'Canvas processing is unavailable.': {
    fr: 'Le traitement de l’image est indisponible.',
    ar: 'معالجة الصور غير متاحة.'
  },
  'PNG encoding failed.': { fr: 'Échec de l’encodage PNG.', ar: 'فشل ترميز PNG.' }
}

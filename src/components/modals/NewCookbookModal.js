import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  Keyboard,
  Alert,
  Dimensions,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import useLanguage from '../../hooks/useLanguage';
import { pickPhotoFromCamera, pickPhotoFromLibrary } from '../../services/photoPickerService';

const COVER_COLORS = [
  '#A7481C', '#2B4C7E', '#1F5C3A', '#5B3A82', '#8A1F4A',
  '#5B3A22', '#2E5F8A', '#7A6B3E', '#8A2F1F', '#3E5C4A',
];

export default function NewCookbookModal({ visible, onClose, onCreate, isCreating, book, onSave, isSaving }) {
  const { t } = useLanguage();
  const isEditMode = !!book;
  const [name, setName] = useState('');
  const [photo, setPhoto] = useState(null);
  const [color, setColor] = useState(COVER_COLORS[0]);
  const [theme, setTheme] = useState('');
  // A cookbook already has a remote cover URL rather than a locally-picked
  // photo when editing — keep it separate from `photo` (which always means
  // "a new photo was just picked") so we know whether to re-upload.
  const [existingCoverUri, setExistingCoverUri] = useState(null);

  // Fill the form only when the sheet opens. Before, it refilled whenever the screen behind
  // re-rendered with a new book object (live sync every 30 s), wiping the name and colour.
  const wasVisible = useRef(false);
  const [kbH, setKbH] = useState(0);
  useEffect(() => {
    const showEv = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEv = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
    const a = Keyboard.addListener(showEv, (e) => setKbH(e?.endCoordinates?.height || 0));
    const b = Keyboard.addListener(hideEv, () => setKbH(0));
    return () => { a.remove(); b.remove(); };
  }, []);

  useEffect(() => {
    const opening = visible && !wasVisible.current;
    wasVisible.current = !!visible;
    if (opening) {
      setName(book?.title || '');
      setTheme(book?.theme || '');
      setPhoto(null);
      setColor(book?.color || COVER_COLORS[0]);
      setExistingCoverUri(book?.cover || null);
    }
  }, [visible]); // eslint-disable-line react-hooks/exhaustive-deps

  const applyPick = (result) => {
    if (result?.permissionDenied) {
      Alert.alert(t('cover_image_optional_label'), t('photo_permission_denied_desc'));
      return;
    }
    if (result?.photo) {
      if (!result.photo.base64) {
        Alert.alert(t('cookbook_create_failed_title'), 'No picture data came back from the photo picker.');
        return;
      }
      setPhoto(result.photo);
      setExistingCoverUri(null);
    }
  };

  // Shrunk on the phone (same as recipe photos) so the upload is small enough to succeed.
  const handleTakePhoto = async () => {
    try {
      applyPick(await pickPhotoFromCamera({ maxWidth: 1600, quality: 0.6 }));
    } catch (e) {
      Alert.alert(t('cookbook_create_failed_title'), String(e?.message || e));
    }
  };

  const handlePickFromLibrary = async () => {
    try {
      applyPick(await pickPhotoFromLibrary({ maxWidth: 1600, quality: 0.6 }));
    } catch (e) {
      Alert.alert(t('cookbook_create_failed_title'), String(e?.message || e));
    }
  };

  const isBusy = isEditMode ? isSaving : isCreating;

  const handleSubmit = () => {
    const trimmed = name.trim();
    if (!trimmed || isBusy) return;
    if (isEditMode) {
      onSave({ name: trimmed, photo, color, theme: theme.trim() });
    } else {
      onCreate({ name: trimmed, photo, color, theme: theme.trim() });
    }
  };

  return (
    <Modal transparent animationType="slide" visible={visible} onRequestClose={onClose}>
      <View style={styles.backdrop}>
          <View style={[styles.sheet, kbH ? { marginBottom: kbH, maxHeight: Dimensions.get('window').height - kbH - 50 } : null]}>
            <View style={styles.headerRow}>
              <Text style={styles.title}>{isEditMode ? t('edit_cookbook_modal_title') : t('new_cookbook_modal_title')}</Text>
              <TouchableOpacity style={styles.closeBtn} activeOpacity={0.85} onPress={onClose}>
                <Text style={styles.closeText}>×</Text>
              </TouchableOpacity>
            </View>

            <ScrollView
              showsVerticalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
              keyboardDismissMode="on-drag"
              contentContainerStyle={styles.scrollContent}
            >
              <TextInput
                value={name}
                onChangeText={setName}
                placeholder={t('cookbook_name_placeholder')}
                placeholderTextColor="#B0AEA9"
                returnKeyType="done"
                onSubmitEditing={Keyboard.dismiss}
                maxLength={60}
                style={styles.nameInput}
              />

              <Text style={styles.sectionLabel}>{t('theme_label')}</Text>
              <TextInput
                value={theme}
                onChangeText={(v) => setTheme(v.slice(0, 40))}
                placeholder={t('theme_placeholder')}
                placeholderTextColor="#B0AEA9"
                returnKeyType="done"
                onSubmitEditing={Keyboard.dismiss}
                style={styles.nameInput}
              />
              <View style={styles.themeChips}>
                {[1, 2, 3, 4, 5, 6, 7, 8].map((n) => {
                  const label = t(`theme_chip_${n}`);
                  return (
                    <TouchableOpacity
                      key={n}
                      activeOpacity={0.85}
                      onPress={() => { Keyboard.dismiss(); setTheme(label); }}
                      style={[styles.themeChip, theme === label ? styles.themeChipOn : null]}
                    >
                      <Text style={[styles.themeChipText, theme === label ? styles.themeChipTextOn : null]}>{label}</Text>
                    </TouchableOpacity>
                  );
                })}
              </View>

              <Text style={styles.sectionLabel}>{t('cover_image_optional_label')}</Text>
              <View style={styles.coverRow}>
                <View style={styles.coverPreview}>
                  {photo ? (
                    <Image source={{ uri: photo.uri }} style={styles.coverPreviewImage} />
                  ) : existingCoverUri ? (
                    <Image source={{ uri: existingCoverUri }} style={styles.coverPreviewImage} />
                  ) : (
                    <Text style={styles.coverPreviewIcon}>📷</Text>
                  )}
                </View>
                <View style={styles.coverBtnsCol}>
                  <TouchableOpacity style={styles.coverBtn} activeOpacity={0.85} onPress={handleTakePhoto}>
                    <Text style={styles.coverBtnText}>{t('take_photo_btn')}</Text>
                  </TouchableOpacity>
                  <TouchableOpacity style={styles.coverBtn} activeOpacity={0.85} onPress={handlePickFromLibrary}>
                    <Text style={styles.coverBtnText}>{t('upload_image_btn')}</Text>
                  </TouchableOpacity>
                  {photo ? (
                    <TouchableOpacity style={styles.coverBtn} activeOpacity={0.85} onPress={() => setPhoto(null)}>
                      <Text style={styles.coverBtnText}>{t('clear_btn')}</Text>
                    </TouchableOpacity>
                  ) : null}
                </View>
              </View>

              <Text style={styles.sectionLabel}>{t('pick_a_color_label')}</Text>
              <View style={styles.colorGrid}>
                {COVER_COLORS.map((swatch) => (
                  <TouchableOpacity
                    key={swatch}
                    activeOpacity={0.85}
                    onPress={() => { Keyboard.dismiss(); setColor(swatch); }}
                    style={[
                      styles.colorSwatch,
                      { backgroundColor: swatch },
                      color === swatch ? styles.colorSwatchSelected : null,
                    ]}
                  >
                    {color === swatch ? <Text style={styles.colorCheck}>✓</Text> : null}
                  </TouchableOpacity>
                ))}
              </View>

              <View style={styles.actionsRow}>
                <TouchableOpacity
                  style={[styles.createBtn, (!name.trim() || isBusy) ? styles.createBtnDisabled : null]}
                  activeOpacity={0.85}
                  onPress={handleSubmit}
                  disabled={!name.trim() || isBusy}
                >
                  {isBusy ? (
                    <ActivityIndicator size="small" color="#F3EEE4" />
                  ) : (
                    <Text style={styles.createBtnText}>{isEditMode ? t('save_changes_btn') : t('create_btn')}</Text>
                  )}
                </TouchableOpacity>
                <TouchableOpacity style={styles.cancelBtn} activeOpacity={0.85} onPress={onClose}>
                  <Text style={styles.cancelBtnText}>{t('cancel_btn')}</Text>
                </TouchableOpacity>
              </View>
            </ScrollView>
          </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.34)',
    justifyContent: 'flex-end',
  },
  sheet: {
    maxHeight: '88%',
    backgroundColor: '#ECF2E6',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    borderWidth: 1,
    borderColor: '#C8D6BE',
    overflow: 'hidden',
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingTop: 20,
    paddingBottom: 14,
    borderBottomWidth: 1,
    borderBottomColor: '#C8D6BE',
  },
  title: {
    color: '#2F4535',
    fontFamily: 'PlayfairDisplay-Bold',
    fontSize: 20,
  },
  closeBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: '#C8D6BE',
    alignItems: 'center',
    justifyContent: 'center',
  },
  closeText: {
    color: '#2F4535',
    fontSize: 20,
    lineHeight: 22,
    fontFamily: 'Jost-Regular',
  },
  scrollContent: {
    paddingHorizontal: 20,
    paddingTop: 18,
    paddingBottom: 30,
  },
  nameInput: {
    borderWidth: 1,
    borderColor: '#C8D6BE',
    borderRadius: 14,
    backgroundColor: '#FFFFFF',
    color: '#2F4535',
    fontFamily: 'Jost-Regular',
    fontSize: 14,
    paddingHorizontal: 14,
    paddingVertical: 14,
  },
  themeChips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 10 },
  themeChip: { borderWidth: 1, borderColor: '#C8D6BE', backgroundColor: '#F7FAF3', borderRadius: 16, paddingHorizontal: 12, paddingVertical: 8 },
  themeChipOn: { backgroundColor: '#3F5645', borderColor: '#3F5645' },
  themeChipText: { color: '#3F5645', fontFamily: 'Jost-Bold', fontSize: 13 },
  themeChipTextOn: { color: '#F3EEE4' },
  sectionLabel: {
    marginTop: 20,
    marginBottom: 10,
    color: '#5C7262',
    fontFamily: 'Jost-Bold',
    fontSize: 11,
    letterSpacing: 1.2,
  },
  coverRow: {
    flexDirection: 'row',
    gap: 12,
  },
  coverPreview: {
    width: 80,
    height: 100,
    borderRadius: 10,
    backgroundColor: '#ECF2E6',
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  coverPreviewImage: {
    width: '100%',
    height: '100%',
  },
  coverPreviewIcon: {
    fontSize: 26,
    opacity: 0.5,
  },
  coverBtnsCol: {
    flex: 1,
    gap: 8,
  },
  coverBtn: {
    borderWidth: 1,
    borderColor: '#C8D6BE',
    borderRadius: 12,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 12,
  },
  coverBtnText: {
    color: '#2F4535',
    fontFamily: 'Jost-Bold',
    fontSize: 12,
  },
  colorGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  colorSwatch: {
    width: 44,
    height: 44,
    borderRadius: 10,
    borderWidth: 2,
    borderColor: 'transparent',
    alignItems: 'center',
    justifyContent: 'center',
  },
  colorSwatchSelected: {
    borderColor: '#FFFFFF',
    borderWidth: 3,
    transform: [{ scale: 1.12 }],
    shadowColor: '#000',
    shadowOpacity: 0.35,
    shadowRadius: 4,
    shadowOffset: { width: 0, height: 2 },
    elevation: 4,
  },
  colorCheck: { color: '#FFFFFF', fontSize: 20, fontFamily: 'Jost-Bold', textAlign: 'center' },
  actionsRow: {
    marginTop: 26,
    flexDirection: 'row',
    gap: 10,
  },
  createBtn: {
    flex: 1,
    borderRadius: 14,
    backgroundColor: '#3F5645',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 16,
  },
  createBtnDisabled: {
    opacity: 0.55,
  },
  createBtnText: {
    color: '#F3EEE4',
    fontFamily: 'Jost-Bold',
    fontSize: 14,
    letterSpacing: 0.5,
  },
  cancelBtn: {
    flex: 1,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#C8D6BE',
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 16,
  },
  cancelBtnText: {
    color: '#2F4535',
    fontFamily: 'Jost-Bold',
    fontSize: 14,
  },
});

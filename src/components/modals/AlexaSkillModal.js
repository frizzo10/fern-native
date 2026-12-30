import React, { useEffect, useState } from 'react';
import { Alert, Linking, Modal, Platform, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import useLanguage from '../../hooks/useLanguage';
import useEntitlement from '../../hooks/useEntitlement';
import { FEATURE_TIERS } from '../../constants/featureAccess';
import UpgradeGateModal from '../UpgradeGateModal';
import { copyAlexaPhrase, copyText } from '../../services/alexaPromo';

// Amazon's own link to one skill ("Quick Link"): sign in to Amazon, turn it on, link the account.
const SKILL_LINK = 'https://alexa-skills.amazon.com/apis/custom/skills/amzn1.ask.skill.76006692-3bd6-42c3-9d38-348501ea9099/launch';

export default function AlexaSkillModal({ visible, onClose }) {
    const { t } = useLanguage();
    const { hasAccess } = useEntitlement();
    const [email, setEmail] = useState('');
    const [help, setHelp] = useState(false);

    // No pop-up tour here: the page itself is the instructions. Show which email to type on Amazon's side.
    useEffect(() => {
        if (!visible) { setHelp(false); return; }
        SecureStore.getItemAsync('fern_user')
            .then((raw) => setEmail(JSON.parse(raw || '{}').email || ''))
            .catch(() => {});
    }, [visible]);

    // Goes straight to the Fern skill on Amazon (no searching). If the phone can't open it, fall back to the app.
    const turnOn = async () => {
        try {
            await Linking.openURL(SKILL_LINK);
        } catch (e) {
            openAlexaApp();
        }
    };

    // The long way round: copy the name, open Alexa, paste it into its search.
    const openAlexaApp = async () => {
        await copyText('Fern Recipes');
        try {
            await Linking.openURL('alexa://');
        } catch (e) {
            const store = Platform.OS === 'ios'
                ? 'https://apps.apple.com/app/amazon-alexa/id944011620'
                : 'https://play.google.com/store/apps/details?id=com.amazon.dee.app';
            Linking.openURL(store).catch(() => {});
        }
    };

    const searchByHand = () => {
        Alert.alert(t('alexa_byhand_title'), t('alexa_byhand_body'), [
            { text: t('cancel_btn'), style: 'cancel' },
            { text: t('alexa_open_app_btn'), onPress: openAlexaApp },
        ]);
    };

    const copyPhrase = async () => {
        await copyAlexaPhrase();
        Alert.alert(t('alexa_copied'));
    };

    if (visible && !hasAccess(FEATURE_TIERS.alexa_skill)) {
        return <UpgradeGateModal visible={visible} onClose={onClose} tier={FEATURE_TIERS.alexa_skill} />;
    }

    return (
        <Modal
            transparent
            animationType="slide"
            visible={visible}
            onRequestClose={onClose}
        >
            <View style={styles.alexaBackdrop}>
                <View style={styles.alexaSheet}>
                    <TouchableOpacity style={styles.alexaCloseBtn} activeOpacity={0.85} onPress={onClose}>
                        <Text style={styles.alexaCloseText}>×</Text>
                    </TouchableOpacity>

                    <ScrollView
                        showsVerticalScrollIndicator={false}
                        contentContainerStyle={styles.alexaContentScroll}
                        keyboardShouldPersistTaps="handled"
                    >
                        <Text style={styles.bigTitle}>{t('alexa_easy_title')}</Text>
                        <Text style={styles.lead}>{t('alexa_easy_sub')}</Text>

                        <View style={styles.step}>
                            <Text style={styles.stepTitle}>{`1. ${t('alexa_easy_1')}`}</Text>
                            <Text style={styles.stepSub}>{t('alexa_easy_1_sub')}</Text>
                            {email ? <Text style={styles.email}>{t('alexa_easy_email', { email })}</Text> : null}
                            <TouchableOpacity testID="alexa-turn-on" style={styles.bigBtn} activeOpacity={0.85} onPress={turnOn}>
                                <Text style={styles.bigBtnText}>{t('alexa_easy_1_btn')}</Text>
                            </TouchableOpacity>
                        </View>

                        <View style={styles.step}>
                            <Text style={styles.stepTitle}>{`2. ${t('alexa_easy_2')}`}</Text>
                            <Text style={styles.phrase}>{`“${t('alexa_phrase')}”`}</Text>
                            <TouchableOpacity style={styles.plainBtn} activeOpacity={0.85} onPress={copyPhrase}>
                                <Text style={styles.plainBtnText}>{t('alexa_copy_btn')}</Text>
                            </TouchableOpacity>
                        </View>

                        <TouchableOpacity style={styles.linkRow} onPress={searchByHand}>
                            <Text style={styles.link}>{t('alexa_easy_nowork')}</Text>
                        </TouchableOpacity>
                        <TouchableOpacity style={styles.linkRow} onPress={() => setHelp((v) => !v)}>
                            <Text style={styles.link}>{t('alexa_easy_social')}</Text>
                        </TouchableOpacity>
                        {help ? <Text style={styles.helpText}>{t('alexa_easy_social_body')}</Text> : null}
                    </ScrollView>
                </View>
            </View>
        </Modal>
    );
}

const styles = StyleSheet.create({
    alexaBackdrop: {
        flex: 1,
        backgroundColor: 'rgba(0,0,0,0.28)',
        justifyContent: 'flex-end',
    },
    alexaSheet: {
        backgroundColor: '#ECF2E6',
        borderTopLeftRadius: 28,
        borderTopRightRadius: 28,
        borderWidth: 1,
        borderColor: '#C8D6BE',
        paddingHorizontal: 16,
        paddingTop: 14,
        paddingBottom: 16,
        height: '88%',
    },
    alexaCloseBtn: {
        position: 'absolute',
        top: 12,
        right: 12,
        width: 38,
        height: 38,
        borderRadius: 19,
        borderWidth: 1,
        borderColor: '#C8D6BE',
        backgroundColor: '#ECF2E6',
        alignItems: 'center',
        justifyContent: 'center',
        zIndex: 2,
    },
    alexaCloseText: {
        fontSize: 26,
        lineHeight: 28,
        color: '#5C7262',
        marginTop: -1,
    },
    alexaContentScroll: { paddingTop: 40, paddingBottom: 30 },
    bigTitle: { color: '#2F4535', fontFamily: 'Playfair-Bold', fontSize: 25, lineHeight: 32, textAlign: 'center' },
    lead: { color: '#5C7262', fontFamily: 'Jost-Regular', fontSize: 15, textAlign: 'center', marginTop: 6, marginBottom: 4 },
    step: { backgroundColor: '#FFFFFF', borderRadius: 18, borderWidth: 1, borderColor: '#C8D6BE', padding: 16, marginTop: 14 },
    stepTitle: { color: '#2F4535', fontFamily: 'Jost-Bold', fontSize: 19 },
    stepSub: { color: '#5C7262', fontFamily: 'Jost-Regular', fontSize: 15, lineHeight: 22, marginTop: 6 },
    email: { color: '#2F4535', fontFamily: 'Jost-SemiBold', fontSize: 14, marginTop: 8 },
    phrase: { color: '#2F4535', fontFamily: 'Playfair-Bold', fontSize: 21, lineHeight: 29, textAlign: 'center', marginTop: 12 },
    bigBtn: { marginTop: 14, backgroundColor: '#4E7A54', borderRadius: 16, alignItems: 'center', paddingVertical: 17 },
    bigBtnText: { color: '#FFFFFF', fontFamily: 'Jost-Bold', fontSize: 18 },
    plainBtn: { marginTop: 14, borderRadius: 16, borderWidth: 1.5, borderColor: '#4E7A54', alignItems: 'center', paddingVertical: 13 },
    plainBtnText: { color: '#3F5645', fontFamily: 'Jost-Bold', fontSize: 16 },
    linkRow: { marginTop: 18, alignItems: 'center' },
    link: { color: '#3F5645', fontFamily: 'Jost-SemiBold', fontSize: 15, textDecorationLine: 'underline', textAlign: 'center' },
    helpText: { color: '#5C7262', fontFamily: 'Jost-Regular', fontSize: 14, lineHeight: 21, marginTop: 10, textAlign: 'center' },
});

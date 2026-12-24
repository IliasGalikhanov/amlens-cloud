// By file: the package's index would put all eighteen styles into the app.
import { Montserrat_300Light } from '@expo-google-fonts/montserrat/300Light';
import { Montserrat_400Regular } from '@expo-google-fonts/montserrat/400Regular';
import { Montserrat_500Medium } from '@expo-google-fonts/montserrat/500Medium';
import { Montserrat_600SemiBold } from '@expo-google-fonts/montserrat/600SemiBold';
import { Montserrat_700Bold } from '@expo-google-fonts/montserrat/700Bold';
import { useFonts } from 'expo-font';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useCallback, useEffect, useState } from 'react';
import { BackHandler, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import type { Payment } from './src/api';
import { BankProvider, useBank } from './src/bank';
import { HistoryScreen } from './src/screens/HistoryScreen';
import { HomeScreen } from './src/screens/HomeScreen';
import { LoginScreen } from './src/screens/LoginScreen';
import { PaymentScreen } from './src/screens/PaymentScreen';
import { PayScreen } from './src/screens/PayScreen';
import { PinScreen } from './src/screens/PinScreen';
import { ProfileScreen } from './src/screens/ProfileScreen';
import { color } from './src/theme';
import { Backdrop } from './src/ui/art';
import { NavBar, type Section } from './src/ui/Screen';

void SplashScreen.preventAutoHideAsync();

type Tab = 'home' | 'history' | 'profile';
type Route = { name: 'pay'; kind: Payment['kind'] } | { name: 'payment'; payment: Payment };

/** Three tabs, and the payment screens above them, the last one on top. */
function Screens() {
  const [tab, setTab] = useState<Tab>('home');
  const [stack, setStack] = useState<Route[]>([]);
  const back = useCallback(() => setStack((routes) => routes.slice(0, -1)), []);
  const open = (payment: Payment) => setStack([{ name: 'payment', payment }]);
  const go = (section: Section) => {
    if (section === 'transfer' || section === 'purchase') setStack([{ name: 'pay', kind: section }]);
    else setTab(section);
  };

  useEffect(() => {
    const listener = BackHandler.addEventListener('hardwareBackPress', () => {
      if (stack.length > 0) back();
      else if (tab !== 'home') setTab('home');
      else return false; // leave the app
      return true;
    });
    return () => listener.remove();
  }, [stack.length, tab, back]);

  const top = stack.at(-1);
  if (top?.name === 'pay') return <PayScreen key={top.kind} kind={top.kind} onBack={back} onDone={open} />;
  if (top?.name === 'payment') return <PaymentScreen key={top.payment.id} initial={top.payment} onClose={back} />;

  const bar = <NavBar current={tab} onGo={go} />;
  switch (tab) {
    case 'history': return <HistoryScreen bar={bar} onOpen={open} />;
    case 'profile': return <ProfileScreen bar={bar} />;
    case 'home': return <HomeScreen bar={bar} onGo={go} onOpen={open} />;
  }
}

function Root({ fontsReady }: { fontsReady: boolean }) {
  const { ready, profile, token } = useBank();
  const shown = ready && fontsReady;
  useEffect(() => { if (shown) void SplashScreen.hideAsync(); }, [shown]);
  if (!shown) return null;
  return (
    <View style={{ flex: 1, backgroundColor: color.bg }}>
      <Backdrop />
      {token ? <Screens /> : profile ? <PinScreen profile={profile} /> : <LoginScreen />}
    </View>
  );
}

export default function App() {
  const [loaded, failed] = useFonts({ Montserrat_300Light, Montserrat_400Regular, Montserrat_500Medium, Montserrat_600SemiBold, Montserrat_700Bold });
  return (
    <SafeAreaProvider>
      <StatusBar style="light" />
      <BankProvider><Root fontsReady={loaded || failed !== null} /></BankProvider>
    </SafeAreaProvider>
  );
}

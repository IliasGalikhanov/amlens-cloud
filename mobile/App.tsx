// By file: the package's index would put all eighteen styles into the app.
import { Inter_300Light } from '@expo-google-fonts/inter/300Light';
import { Inter_400Regular } from '@expo-google-fonts/inter/400Regular';
import { Inter_500Medium } from '@expo-google-fonts/inter/500Medium';
import { Inter_600SemiBold } from '@expo-google-fonts/inter/600SemiBold';
import { Inter_700Bold } from '@expo-google-fonts/inter/700Bold';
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
import { color } from './src/theme';
import { Grid } from './src/ui/Grid';

void SplashScreen.preventAutoHideAsync();

type Route = { name: 'history' } | { name: 'pay'; kind: Payment['kind'] } | { name: 'payment'; payment: Payment };

/** Screens above the home screen, the last one on top. */
function Screens() {
  const [stack, setStack] = useState<Route[]>([]);
  const back = useCallback(() => setStack((routes) => routes.slice(0, -1)), []);
  const push = (route: Route) => setStack((routes) => [...routes, route]);
  const open = (payment: Payment) => push({ name: 'payment', payment });

  useEffect(() => {
    const listener = BackHandler.addEventListener('hardwareBackPress', () => {
      if (stack.length === 0) return false; // leave the app
      back();
      return true;
    });
    return () => listener.remove();
  }, [stack.length, back]);

  const top = stack.at(-1);
  switch (top?.name) {
    case 'history': return <HistoryScreen onBack={back} onOpen={open} />;
    case 'pay': return <PayScreen kind={top.kind} onBack={back} onDone={(payment) => setStack([{ name: 'payment', payment }])} />;
    case 'payment': return <PaymentScreen key={top.payment.id} initial={top.payment} onClose={back} />;
    default:
      return (
        <HomeScreen onOpen={open} onHistory={() => push({ name: 'history' })}
          onTransfer={() => push({ name: 'pay', kind: 'transfer' })} onPurchase={() => push({ name: 'pay', kind: 'purchase' })} />
      );
  }
}

function Root({ fontsReady }: { fontsReady: boolean }) {
  const { ready, token } = useBank();
  const shown = ready && fontsReady;
  useEffect(() => { if (shown) void SplashScreen.hideAsync(); }, [shown]);
  if (!shown) return null;
  return (
    <View style={{ flex: 1, backgroundColor: color.canvas }}>
      <Grid color="rgba(25,28,31,0.045)" id="page" />
      {token ? <Screens /> : <LoginScreen />}
    </View>
  );
}

export default function App() {
  const [loaded, failed] = useFonts({ Inter_300Light, Inter_400Regular, Inter_500Medium, Inter_600SemiBold, Inter_700Bold });
  return (
    <SafeAreaProvider>
      <StatusBar style="dark" />
      <BankProvider><Root fontsReady={loaded || failed !== null} /></BankProvider>
    </SafeAreaProvider>
  );
}

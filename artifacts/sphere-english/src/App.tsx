import { Switch, Route, Router as WouterRouter, Redirect, useLocation } from "wouter";
import StagingBanner from "./components/StagingBanner";
import InstallPrompt from "./components/InstallPrompt";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import { AuthProvider, useAuth } from "./hooks/use-auth";
import { useFeature } from "./hooks/use-feature";
import "./lib/fetch-interceptor";
import { useEffect, lazy, Suspense, type ReactNode, type ComponentType } from "react";
import { API } from "@/lib/api-url";
import { MobileBackFab } from "@/components/mobile";
import { DashboardLayout } from "./components/layout/DashboardLayout";
import { SubscriptionProvider } from "./lib/subscription-context";
import { withProGate } from "./components/subscription/ProGate";
import ErrorBoundary from "./components/ErrorBoundary";
import { useRouteTitle } from "./hooks/useRouteTitle";

// ─── Lazy-loaded pages — bundle başına bir chunk, ilk yüklemeyi hızlandırır ──
const NotFound        = lazy(() => import("@/pages/not-found"));
const Login           = lazy(() => import("./pages/auth/Login"));
const Register        = lazy(() => import("./pages/auth/Register"));
const SetupPassword   = lazy(() => import("./pages/SetupPassword"));
const EbookActivate   = lazy(() => import("./pages/EbookActivate"));
const MyEbooks        = lazy(() => import("./pages/MyEbooks"));
const BookPractice    = lazy(() => import("./pages/BookPractice"));
const BookReader      = lazy(() => import("./pages/BookReader")); // pdf.js yalnızca okuyucu açılınca yüklenir
const ForgotPassword  = lazy(() => import("./pages/ForgotPassword"));
const Dashboard       = lazy(() => import("./pages/dashboard"));
const CourseList      = lazy(() => import("./pages/courses/CourseList"));
const CourseDetail    = lazy(() => import("./pages/courses/CourseDetail"));
const LessonPlayer    = lazy(() => import("./pages/courses/LessonPlayer"));

// Admin
const AdminUsers          = lazy(() => import("./pages/admin/Users"));
const AdminAnalytics      = lazy(() => import("./pages/admin/Analytics"));
const AdminContentEngine  = lazy(() => import("./pages/admin/ContentEngine"));
const AdminTeacherApps    = lazy(() => import("./pages/admin/TeacherApplications"));
const AdminEbooks         = lazy(() => import("./pages/admin/AdminEbooks"));
const AdminEbookMarketing = lazy(() => import("./pages/admin/AdminEbookMarketing"));
const AdminMonitoring     = lazy(() => import("./pages/admin/AdminMonitoring"));
const AdminEbookForm      = lazy(() => import("./pages/admin/AdminEbookForm"));
const AdminEbookPurchases = lazy(() => import("./pages/admin/AdminEbookPurchases"));
const AdminCourses        = lazy(() => import("./pages/admin/Courses"));
// Marketing site kurs katalog yönetimi (bireysel grup programları) — LMS Courses'tan ayrı
const AdminMarketingCourses     = lazy(() => import("./pages/admin/AdminCourses"));
const AdminMarketingCourseForm  = lazy(() => import("./pages/admin/AdminCourseForm"));
const AdminCourseOrders         = lazy(() => import("./pages/admin/AdminCourseOrders"));
const Announcements       = lazy(() => import("./pages/admin/Announcements"));
const AdminCompanies      = lazy(() => import("./pages/admin/Companies"));
const AdminSupport        = lazy(() => import("./pages/admin/AdminSupport"));
const AdminVocab          = lazy(() => import("./pages/admin/AdminVocab"));
const VocabHub            = lazy(() => import("./pages/student/VocabHub"));
const AdminGroups         = lazy(() => import("./pages/admin/Groups"));
const AdminTeachers       = lazy(() => import("./pages/admin/Teachers"));
const AdminStudents       = lazy(() => import("./pages/admin/Students"));
const AdminLiveClasses    = lazy(() => import("./pages/admin/AdminLiveClasses"));
const AdminMaterials      = lazy(() => import("./pages/admin/AdminMaterials"));
const AdminSpeakingClub   = lazy(() => import("./pages/admin/SpeakingClub"));
const AdminMarketing      = lazy(() => import("./pages/admin/Marketing"));
const WebAnalytics        = lazy(() => import("./pages/admin/WebAnalytics"));
const AdminInstagramBot   = lazy(() => import("./pages/admin/AdminInstagramBot"));
const AdminWhatsAppBot    = lazy(() => import("./pages/admin/AdminWhatsAppBot"));
const AdminAffiliates     = lazy(() => import("./pages/admin/AdminAffiliates"));
const AdminCoupons        = lazy(() => import("./pages/admin/AdminCoupons"));
const AdminBackups        = lazy(() => import("./pages/admin/AdminBackups"));
const AdminSmokeTests     = lazy(() => import("./pages/admin/AdminSmokeTests"));
const AdminBundles        = lazy(() => import("./pages/admin/AdminBundles"));
const AdminInvoices       = lazy(() => import("./pages/admin/AdminInvoices"));
const AdminMailTemplates  = lazy(() => import("./pages/admin/AdminMailTemplates"));
const AdminMedia  = lazy(() => import("./pages/admin/AdminMedia"));
const AdminPopups  = lazy(() => import("./pages/admin/AdminPopups"));
const AdminEbookPractice = lazy(() => import("./pages/admin/AdminEbookPractice"));
const AdminEbookGrants = lazy(() => import("./pages/admin/AdminEbookGrants"));
const AdminBlog = lazy(() => import("./pages/admin/AdminBlog"));
const AdminLessonLogs = lazy(() => import("./pages/admin/AdminLessonLogs"));
const TeacherHomework = lazy(() => import("./pages/teacher/TeacherHomework"));
const StudentHomework = lazy(() => import("./pages/student/StudentHomework"));
const AdminCampaigns = lazy(() => import("./pages/admin/AdminCampaigns"));
const AdminHomeBanners = lazy(() => import("./pages/admin/AdminHomeBanners"));
const AdminOutbound       = lazy(() => import("./pages/admin/Outbound"));
const AdminPayments       = lazy(() => import("./pages/admin/AdminPayments"));
const AdminDemo           = lazy(() => import("./pages/admin/AdminDemo"));
const AdminContent        = lazy(() => import("./pages/admin/AdminContent"));
const AdminScenes         = lazy(() => import("./pages/admin/AdminScenes"));
const AdminContentInventory = lazy(() => import("./pages/admin/AdminContentInventory"));
const AdminAIContentGenerator = lazy(() => import("./pages/admin/AdminAIContentGenerator"));
const AdminCareer         = lazy(() => import("./pages/admin/AdminCareer"));
const CareerPage          = lazy(() => import("./pages/student/Career"));
const Partner             = lazy(() => import("./pages/Partner"));
const PartnerApply        = lazy(() => import("./pages/PartnerApply"));
const HelpCenter          = lazy(() => import("./pages/help/HelpCenter"));
const HelpArticle         = lazy(() => import("./pages/help/HelpArticle"));
const AdminHelpCenter     = lazy(() => import("./pages/admin/AdminHelpCenter"));
const AdminReminders      = lazy(() => import("./pages/admin/AdminReminders"));
const AdminTutorLessons   = lazy(() => import("./pages/admin/AdminTutorLessons"));
const AdminTutorVoice     = lazy(() => import("./pages/admin/AdminTutorVoice"));
const AdminChatbotFaqs    = lazy(() => import("./pages/admin/ChatbotFaqs"));
const MebReport           = lazy(() => import("./pages/admin/MebReport"));
const AdminModules        = lazy(() => import("./pages/admin/AdminModules"));
const AdminSubscriptions  = lazy(() => import("./pages/admin/AdminSubscriptions"));

// Common
const LiveClasses   = lazy(() => import("./pages/live-classes/LiveClasses"));
const Quizzes       = lazy(() => import("./pages/quizzes/Quizzes"));
const ProgressPage  = lazy(() => import("./pages/progress/Progress"));
const Leaderboard   = lazy(() => import("./pages/leaderboard/Leaderboard"));
const Certificates  = lazy(() => import("./pages/certificates/Certificates"));
const Messages      = lazy(() => import("./pages/messages/Messages"));
const Profile       = lazy(() => import("./pages/profile/Profile"));

// Teacher
const TeacherCourses        = lazy(() => import("./pages/teacher/TeacherCourses"));
const TeacherStudents       = lazy(() => import("./pages/teacher/TeacherStudents"));
const TeacherProgress       = lazy(() => import("./pages/teacher/TeacherProgress"));
const TeacherProgressDetail = lazy(() => import("./pages/teacher/TeacherProgressDetail"));
const TeacherQuizzes        = lazy(() => import("./pages/teacher/TeacherQuizzes"));
const TeacherSpeakingClub   = lazy(() => import("./pages/teacher/TeacherSpeakingClub"));
const TeacherMessages       = lazy(() => import("./pages/teacher/TeacherMessages"));
const TeacherLiveClasses    = lazy(() => import("./pages/teacher/TeacherLiveClasses"));
const TeacherMaterials      = lazy(() => import("./pages/teacher/TeacherMaterials"));

// Corporate
const CorporateDashboard  = lazy(() => import("./pages/corporate/CorporateDashboard"));
const CorporateStudents   = lazy(() => import("./pages/corporate/CorporateStudents"));
const CorporateReports    = lazy(() => import("./pages/corporate/CorporateReports"));
const CorporateAIReport   = lazy(() => import("./pages/corporate/CorporateAIReport"));

// Student
const LevelExams              = lazy(() => import("./pages/student/LevelExams"));
const LevelExamTaking         = lazy(() => import("./pages/student/LevelExamTaking"));
const StudentSpeakingClub     = lazy(() => import("./pages/student/StudentSpeakingClub"));
const StudentMaterials        = lazy(() => import("./pages/student/StudentMaterials"));
const Forum                   = lazy(() => import("./pages/student/Forum"));
const PronunciationCoach      = lazy(() => import("./pages/student/PronunciationCoach"));
const WritingCoach            = lazy(() => import("./pages/student/WritingCoach"));
const VocabGame               = lazy(() => import("./pages/student/VocabGame"));
const GrammarCoach            = lazy(() => import("./pages/student/GrammarCoach"));
const SimulationMode          = lazy(() => import("./pages/student/SimulationMode"));
const StudentSettings         = lazy(() => import("./pages/student/StudentSettings"));
const InterviewSimulator      = lazy(() => import("./pages/student/InterviewSimulator"));
const PresentationSimulator   = lazy(() => import("./pages/student/PresentationSimulator"));
const AIQuizGenerator         = lazy(() => import("./pages/student/AIQuizGenerator"));
const AITutor                 = lazy(() => import("./pages/student/AITutor"));
const LearningPath            = lazy(() => import("./pages/student/LearningPath"));
const SpeakingScenes          = lazy(() => import("./pages/student/SpeakingScenes"));
const BusinessCards           = lazy(() => import("./pages/student/BusinessCards"));
const NotificationPreferences = lazy(() => import("./pages/student/NotificationPreferences"));
const ReferralPage            = lazy(() => import("./pages/student/ReferralPage"));
const LearningMap             = lazy(() => import("./pages/student/LearningMap"));
const RewardsPage             = lazy(() => import("./pages/student/Rewards"));
const MobileDemo              = lazy(() => import("./pages/admin/MobileDemo"));
const MobileHome              = lazy(() => import("./pages/m/MobileHome"));
const MobilePractice          = lazy(() => import("./pages/m/MobilePractice"));
const MobileLibrary           = lazy(() => import("./pages/m/MobileLibrary"));
const MobileRewards           = lazy(() => import("./pages/m/MobileRewards"));
const MobileProfile           = lazy(() => import("./pages/m/MobileProfile"));
const MobilePronunciationCoach = lazy(() => import("./pages/m/MobilePronunciationCoach"));
const MobileAIQuiz             = lazy(() => import("./pages/m/MobileAIQuiz"));
const MobileWritingCoach       = lazy(() => import("./pages/m/MobileWritingCoach"));
const MobileGrammarCoach       = lazy(() => import("./pages/m/MobileGrammarCoach"));
const MobileVocabGame          = lazy(() => import("./pages/m/MobileVocabGame"));
const MobileVocabHub           = lazy(() => import("./pages/m/MobileVocabHub"));
const MobileSimulationMode     = lazy(() => import("./pages/m/MobileSimulationMode"));
const MobileInterviewSim       = lazy(() => import("./pages/m/MobileInterviewSim"));
const MobilePresentationSim    = lazy(() => import("./pages/m/MobilePresentationSim"));
const MobileAITutor            = lazy(() => import("./pages/m/MobileAITutor"));
const MobileLearningPath       = lazy(() => import("./pages/m/MobileLearningPath"));
const MobileLevelExams         = lazy(() => import("./pages/m/MobileLevelExams"));
const MobileLevelExamTaking    = lazy(() => import("./pages/m/MobileLevelExamTaking"));
const MobileSpeakingScenes     = lazy(() => import("./pages/m/MobileSpeakingScenes"));
const MobileSpeakingSceneRunner = lazy(() => import("./pages/m/MobileSpeakingSceneRunner"));
const MobileMaterials          = lazy(() => import("./pages/m/MobileMaterials"));
const MobileSpeakingClub       = lazy(() => import("./pages/m/MobileSpeakingClub"));
const MobileDiscover           = lazy(() => import("./pages/m/MobileDiscover"));
const Discover                = lazy(() => import("./pages/student/Discover"));
const MyReport                = lazy(() => import("./pages/student/MyReport"));
const SpeakingSceneRunner     = lazy(() => import("./pages/student/SpeakingSceneRunner"));
const AIStudio                = lazy(() => import("./pages/AIStudio"));
const PlacementTest           = lazy(() => import("./pages/PlacementTest"));
const Onboarding              = lazy(() => import("./pages/Onboarding"));
const Subscription            = lazy(() => import("./pages/student/Subscription"));

// Pro gate sarmalanmış versiyonlar — withProGate plain ComponentType bekliyor
const PronunciationCoachPro    = withProGate(PronunciationCoach    as ComponentType<any>, "student-pronunciation-coach", "Telaffuz Koçu");
const WritingCoachPro          = withProGate(WritingCoach          as ComponentType<any>, "student-writing-coach",        "Yazma Koçu");
const VocabGamePro             = withProGate(VocabGame             as ComponentType<any>, "student-vocab-game",           "Kelime Oyunu");
const GrammarCoachPro          = withProGate(GrammarCoach          as ComponentType<any>, "student-grammar-coach",        "Dilbilgisi Koçu");
const SimulationModePro        = withProGate(SimulationMode        as ComponentType<any>, "student-simulation-mode",      "İş Senaryoları");
const InterviewSimulatorPro    = withProGate(InterviewSimulator    as ComponentType<any>, "student-interview-sim",        "Mülakat Simülatörü");
const PresentationSimulatorPro = withProGate(PresentationSimulator as ComponentType<any>, "student-presentation-sim",     "Sunum Simülatörü");
const AIQuizGeneratorPro       = withProGate(AIQuizGenerator       as ComponentType<any>, "student-ai-quiz",              "Akıllı Quiz");
const AITutorPro               = withProGate(AITutor               as ComponentType<any>, "student-ai-tutor",             "AI Öğretmen Lara");
const LearningPathPro          = withProGate(LearningPath          as ComponentType<any>, "student-learning-path",        "Öğrenme Yolu");

const queryClient = new QueryClient({
  defaultOptions: {
    queries: { retry: 1, staleTime: 30000 },
  }
});

function PageLoader() {
  return (
    <div className="h-screen w-full flex items-center justify-center">
      <div className="flex flex-col items-center gap-4">
        <div className="animate-spin h-10 w-10 border-4 border-primary border-t-transparent rounded-full" />
        <p className="text-muted-foreground text-sm font-medium">Loading...</p>
      </div>
    </div>
  );
}

function ProtectedRoute({ component: Component, allowedRoles, skipPlacementCheck, featureKey }: { component: any, allowedRoles?: string[], skipPlacementCheck?: boolean, featureKey?: string }) {
  const { user, isLoading, isAuthenticated } = useAuth();
  const [location] = useLocation();
  const featureEnabled = useFeature(featureKey);

  if (isLoading) return <PageLoader />;
  if (!isAuthenticated) return <Redirect to="/login" />;
  if (allowedRoles && user && !allowedRoles.includes(user.role)) return <Redirect to="/dashboard" />;

  // Modül admin panelinden kapatıldıysa route'a direkt erişim de engelli
  if (featureKey && !featureEnabled && user?.role !== "admin") {
    // Mobil route'tan geldiyse mobil hub'a dön, aksi halde /dashboard
    return <Redirect to={location.startsWith("/m/") ? "/m/pratik" : "/dashboard"} />;
  }

  // Kitaplarım: e-kitap alıcısı karşılama/seviye testine zorlanmadan kitaplarına ulaşır.
  // (Router'daki istisna tek başına yetmiyordu; bu bileşen de aynı yönlendirmeyi yapıyordu.)
  const isLibrary = location.startsWith("/kitaplarim") || location.startsWith("/student/homework"); // kitap ve ödev: teste zorlamadan aç

  if (
    !skipPlacementCheck &&
    !isLibrary &&
    user?.role === "student" &&
    !user?.company &&
    user?.onboardingCompleted !== true &&
    location !== "/onboarding"
  ) {
    return <Redirect to="/onboarding" />;
  }

  if (
    !skipPlacementCheck &&
    !isLibrary &&
    user?.role === "student" &&
    !user?.company &&
    user?.placementTestCompleted === false &&
    location !== "/placement-test" &&
    location !== "/onboarding"
  ) {
    return <Redirect to="/placement-test" />;
  }

  return <Component />;
}

function LayoutWrapper({ component: Component, allowedRoles, featureKey, noLayout }: { component: any, allowedRoles?: string[], featureKey?: string, noLayout?: boolean }) {
  return (
    <ProtectedRoute
      allowedRoles={allowedRoles}
      featureKey={featureKey}
      component={() => (
        noLayout ? <Component /> : (
          <DashboardLayout>
            <Component />
            <MobileBackFab />
          </DashboardLayout>
        )
      )}
    />
  );
}

function PlacementTestRoute() {
  const { user, isLoading, isAuthenticated } = useAuth();
  if (isLoading) return <PageLoader />;
  if (!isAuthenticated) return <Redirect to="/login" />;
  return <PlacementTest />;
}

function OnboardingRoute() {
  const { isLoading, isAuthenticated, user } = useAuth();
  if (isLoading) return <PageLoader />;
  if (!isAuthenticated) return <Redirect to="/login" />;
  // Zaten tamamladıysa dashboard'a git
  if (user?.onboardingCompleted === true) return <Redirect to="/dashboard" />;
  return <Onboarding />;
}

function Router() {
  const { isAuthenticated, user } = useAuth();
  const [location] = useLocation();

  // Browser sekme başlığını route'a göre güncel tut
  useRouteTitle();

  if (isAuthenticated && location === "/") {
    if (user?.role === "corporate") return <Redirect to="/corporate/dashboard" />;
    if (user?.role === "student" && !user?.company && user?.onboardingCompleted !== true) return <Redirect to="/onboarding" />;
    if (user?.role === "student" && !user?.company && user?.placementTestCompleted === false) return <Redirect to="/placement-test" />;
    return <Redirect to="/dashboard" />;
  }

  // Onboarding tamamlanmamış öğrenci → /onboarding'e yönlendir
  if (
    isAuthenticated &&
    user?.role === "student" &&
    !user?.company &&
    user?.onboardingCompleted !== true &&
    location !== "/onboarding" &&
    !location.startsWith("/kitaplarim") && // e-kitap alıcısı önce kitaplarını görsün
    !location.startsWith("/student/homework") && // eğitmenin verdiği ödev
    !location.startsWith("/logout")
  ) {
    return <Redirect to="/onboarding" />;
  }

  // Direct URL session-loss fix: placement test tamamlanmamış öğrenci
  // farklı sayfaya gitmeye çalışırsa /placement-test'e yönlendir (login'e değil)
  if (
    isAuthenticated &&
    user?.role === "student" &&
    !user?.company &&
    user?.placementTestCompleted === false &&
    location !== "/placement-test" &&
    location !== "/onboarding" &&
    !location.startsWith("/student/level-exams") &&
    !location.startsWith("/profile") &&
    !location.startsWith("/kitaplarim") &&
    !location.startsWith("/student/homework") &&
    !location.startsWith("/logout")
  ) {
    return <Redirect to="/placement-test" />;
  }

  return (
    <Suspense fallback={<PageLoader />}>
      <Switch>
        {/* Public */}
        <Route path="/"><Redirect to="/login" /></Route>
        <Route path="/login" component={Login} />
        <Route path="/register" component={Register} />
        <Route path="/sifre-belirle" component={SetupPassword} />
        <Route path="/kitaplarim/etkinlestir" component={EbookActivate} />
        <Route path="/kitaplarim"><LayoutWrapper component={MyEbooks} allowedRoles={['student', 'admin', 'teacher', 'corporate']} /></Route>
        <Route path="/kitaplarim/:id/oku"><LayoutWrapper component={BookReader} allowedRoles={['student', 'admin', 'teacher', 'corporate']} noLayout /></Route>
        <Route path="/kitaplarim/:id"><LayoutWrapper component={BookPractice} allowedRoles={['student', 'admin', 'teacher', 'corporate']} /></Route>
        <Route path="/sifremi-unuttum" component={ForgotPassword} />
        <Route path="/ai-studio" component={AIStudio} />
        <Route path="/yardim" component={HelpCenter} />
        <Route path="/yardim/:slug" component={HelpArticle} />
        <Route path="/placement-test" component={PlacementTestRoute} />
        <Route path="/onboarding">
          <OnboardingRoute />
        </Route>

        {/* Common Protected */}
        <Route path="/dashboard"><LayoutWrapper component={Dashboard} /></Route>
        <Route path="/messages"><LayoutWrapper component={Messages} /></Route>
        <Route path="/profile"><LayoutWrapper component={Profile} /></Route>

        {/* Student Routes */}
        <Route path="/courses"><LayoutWrapper component={CourseList} featureKey="student-courses" /></Route>
        <Route path="/courses/:courseId/lessons/:lessonId"><LayoutWrapper component={LessonPlayer} featureKey="student-courses" /></Route>
        <Route path="/courses/:id"><LayoutWrapper component={CourseDetail} featureKey="student-courses" /></Route>
        <Route path="/progress"><LayoutWrapper component={ProgressPage} featureKey="student-progress" /></Route>
        <Route path="/live-classes"><LayoutWrapper component={LiveClasses} featureKey="student-live-classes" /></Route>
        <Route path="/quizzes"><LayoutWrapper component={Quizzes} featureKey="student-quizzes" /></Route>
        <Route path="/leaderboard"><LayoutWrapper component={Leaderboard} featureKey="student-leaderboard" /></Route>
        <Route path="/certificates"><LayoutWrapper component={Certificates} featureKey="student-certificates" /></Route>
        <Route path="/student/speaking-club"><LayoutWrapper component={StudentSpeakingClub} allowedRoles={['student']} featureKey="student-speaking-club" /></Route>
        <Route path="/student/materials"><LayoutWrapper component={StudentMaterials} allowedRoles={['student']} featureKey="student-materials" /></Route>
        <Route path="/student/homework/:aid"><LayoutWrapper component={StudentHomework} allowedRoles={['student', 'admin', 'teacher']} /></Route>
        <Route path="/student/homework"><LayoutWrapper component={StudentHomework} allowedRoles={['student', 'admin', 'teacher']} /></Route>
        <Route path="/teacher/homework"><LayoutWrapper component={TeacherHomework} allowedRoles={['teacher', 'admin']} /></Route>
        <Route path="/admin/ders-gunlukleri"><LayoutWrapper component={AdminLessonLogs} allowedRoles={['admin']} /></Route>
        {/* Abonelik kaldırıldı — öğrenci erişemez, admin panelinden /admin/subscriptions'a bakabilir */}
        <Route path="/student/subscription"><LayoutWrapper component={Subscription} allowedRoles={['admin']} /></Route>
        <Route path="/student/pronunciation-coach"><LayoutWrapper component={PronunciationCoachPro} allowedRoles={['student', 'admin']} featureKey="student-pronunciation-coach" /></Route>
        <Route path="/student/writing-coach"><LayoutWrapper component={WritingCoachPro} allowedRoles={['student', 'admin']} featureKey="student-writing-coach" /></Route>
        <Route path="/student/vocab-game"><LayoutWrapper component={VocabGamePro} allowedRoles={['student', 'admin']} featureKey="student-vocab-game" /></Route>
        <Route path="/student/grammar-coach"><LayoutWrapper component={GrammarCoachPro} allowedRoles={['student', 'admin']} featureKey="student-grammar-coach" /></Route>
        <Route path="/student/simulation-mode"><LayoutWrapper component={SimulationModePro} allowedRoles={['student', 'admin']} featureKey="student-simulation-mode" /></Route>
        <Route path="/student/settings"><LayoutWrapper component={StudentSettings} allowedRoles={['student']} /></Route>
        <Route path="/student/interview-sim"><LayoutWrapper component={InterviewSimulatorPro} allowedRoles={['student', 'admin']} featureKey="student-interview-sim" /></Route>
        <Route path="/student/presentation-sim"><LayoutWrapper component={PresentationSimulatorPro} allowedRoles={['student', 'admin']} featureKey="student-presentation-sim" /></Route>
        <Route path="/student/ai-quiz"><LayoutWrapper component={AIQuizGeneratorPro} allowedRoles={['student', 'admin']} featureKey="student-ai-quiz" /></Route>
        <Route path="/student/ai-tutor"><LayoutWrapper component={AITutorPro} allowedRoles={['student', 'admin']} featureKey="student-ai-tutor" /></Route>
        <Route path="/student/learning-path"><LayoutWrapper component={LearningPathPro} allowedRoles={['student', 'admin']} featureKey="student-learning-path" /></Route>
        {/* Speaking role-play sahneleri — free tier de erişebilir (endpoint içinde quota kontrolü) */}
        <Route path="/student/speaking-scenes"><LayoutWrapper component={SpeakingScenes} allowedRoles={['student', 'admin']} featureKey="student-speaking-scenes" /></Route>
        <Route path="/is-kartlari"><LayoutWrapper component={BusinessCards} allowedRoles={['student', 'admin']} /></Route>
        <Route path="/student/business-cards"><LayoutWrapper component={BusinessCards} allowedRoles={['student', 'admin']} /></Route>
        <Route path="/ayarlar/bildirimler"><LayoutWrapper component={NotificationPreferences} allowedRoles={['student', 'admin', 'teacher']} /></Route>
        <Route path="/davet"><LayoutWrapper component={ReferralPage} allowedRoles={['student', 'admin', 'teacher']} /></Route>
        <Route path="/yolculugum"><LayoutWrapper component={LearningMap} allowedRoles={['student', 'admin', 'teacher']} /></Route>
        <Route path="/odullerim"><LayoutWrapper component={RewardsPage} allowedRoles={['student', 'admin', 'teacher']} /></Route>
        <Route path="/admin/mobil-demo"><LayoutWrapper component={MobileDemo} allowedRoles={['admin']} /></Route>

        {/* Mobil paralel rotalar — TabBar navigation ile */}
        <Route path="/m/anasayfa"><LayoutWrapper component={MobileHome} allowedRoles={['student', 'admin', 'teacher']} noLayout /></Route>
        <Route path="/m/pratik"><LayoutWrapper component={MobilePractice} allowedRoles={['student', 'admin', 'teacher']} noLayout /></Route>
        <Route path="/m/kutuphane"><LayoutWrapper component={MobileLibrary} allowedRoles={['student', 'admin', 'teacher']} noLayout /></Route>
        <Route path="/m/kazanim"><LayoutWrapper component={MobileRewards} allowedRoles={['student', 'admin', 'teacher']} noLayout /></Route>
        <Route path="/m/profil"><LayoutWrapper component={MobileProfile} allowedRoles={['student', 'admin', 'teacher']} noLayout /></Route>
        <Route path="/m/pratik/konusma-kocu"><LayoutWrapper component={MobilePronunciationCoach} allowedRoles={['student', 'admin', 'teacher']} featureKey="student-pronunciation-coach" noLayout /></Route>
        <Route path="/m/pratik/akilli-quiz"><LayoutWrapper component={MobileAIQuiz} allowedRoles={['student', 'admin', 'teacher']} featureKey="student-ai-quiz" noLayout /></Route>
        <Route path="/m/pratik/yazma-kocu"><LayoutWrapper component={MobileWritingCoach} allowedRoles={['student', 'admin', 'teacher']} featureKey="student-writing-coach" noLayout /></Route>
        <Route path="/m/pratik/dilbilgisi-kocu"><LayoutWrapper component={MobileGrammarCoach} allowedRoles={['student', 'admin', 'teacher']} featureKey="student-grammar-coach" noLayout /></Route>
        <Route path="/m/pratik/kelime-oyunu"><LayoutWrapper component={MobileVocabGame} allowedRoles={['student', 'admin', 'teacher']} featureKey="student-vocab-game" noLayout /></Route>
        <Route path="/m/pratik/kelime-hub"><LayoutWrapper component={MobileVocabHub} allowedRoles={['student', 'admin', 'teacher']} noLayout /></Route>
        <Route path="/m/pratik/is-senaryolari"><LayoutWrapper component={MobileSimulationMode} allowedRoles={['student', 'admin', 'teacher']} featureKey="student-simulation-mode" noLayout /></Route>
        <Route path="/m/pratik/mulakat-sim"><LayoutWrapper component={MobileInterviewSim} allowedRoles={['student', 'admin', 'teacher']} featureKey="student-interview-sim" noLayout /></Route>
        <Route path="/m/pratik/sunum-sim"><LayoutWrapper component={MobilePresentationSim} allowedRoles={['student', 'admin', 'teacher']} featureKey="student-presentation-sim" noLayout /></Route>
        <Route path="/m/pratik/ai-ogretmen"><LayoutWrapper component={MobileAITutor} allowedRoles={['student', 'admin', 'teacher']} featureKey="student-ai-tutor" noLayout /></Route>
        <Route path="/m/pratik/ogrenme-yolu"><LayoutWrapper component={MobileLearningPath} allowedRoles={['student', 'admin', 'teacher']} featureKey="student-learning-path" noLayout /></Route>
        <Route path="/m/pratik/seviye-sinavlari"><LayoutWrapper component={MobileLevelExams} allowedRoles={['student', 'admin', 'teacher']} featureKey="student-level-exams" noLayout /></Route>
        <Route path="/m/pratik/seviye-sinavlari/:level"><LayoutWrapper component={MobileLevelExamTaking} allowedRoles={['student', 'admin', 'teacher']} featureKey="student-level-exams" noLayout /></Route>
        <Route path="/m/pratik/konusma-sahneleri"><LayoutWrapper component={MobileSpeakingScenes} allowedRoles={['student', 'admin', 'teacher']} featureKey="student-speaking-scenes" noLayout /></Route>
        <Route path="/m/pratik/konusma-sahneleri/:slug"><LayoutWrapper component={MobileSpeakingSceneRunner} allowedRoles={['student', 'admin', 'teacher']} featureKey="student-speaking-scenes" noLayout /></Route>
        <Route path="/m/pratik/materyaller"><LayoutWrapper component={MobileMaterials} allowedRoles={['student', 'admin', 'teacher']} featureKey="student-materials" noLayout /></Route>
        <Route path="/m/pratik/speaking-club"><LayoutWrapper component={MobileSpeakingClub} allowedRoles={['student', 'admin', 'teacher']} featureKey="student-speaking-club" noLayout /></Route>
        <Route path="/m/pratik/kesfet"><LayoutWrapper component={MobileDiscover} allowedRoles={['student', 'admin', 'teacher']} featureKey="student-discover" noLayout /></Route>
        <Route path="/kesfet"><LayoutWrapper component={Discover} allowedRoles={['student', 'admin', 'corporate']} /></Route>
        <Route path="/raporum"><LayoutWrapper component={MyReport} allowedRoles={['student', 'admin', 'corporate']} /></Route>
        <Route path="/student/speaking-scenes/:slug"><LayoutWrapper component={SpeakingSceneRunner} allowedRoles={['student', 'admin']} featureKey="student-speaking-scenes" /></Route>
        <Route path="/student/level-exams"><LayoutWrapper component={LevelExams} allowedRoles={['student', 'admin']} featureKey="student-level-exams" /></Route>
        <Route path="/student/level-exams/:level"><LayoutWrapper component={LevelExamTaking} allowedRoles={['student', 'admin']} /></Route>
        <Route path="/forum"><LayoutWrapper component={Forum} featureKey="student-forum" /></Route>

        {/* Teacher Routes */}
        <Route path="/teacher/courses"><LayoutWrapper component={TeacherCourses} allowedRoles={['teacher', 'admin']} /></Route>
        <Route path="/teacher/live-classes"><LayoutWrapper component={TeacherLiveClasses} allowedRoles={['teacher', 'admin']} /></Route>
        <Route path="/teacher/materials"><LayoutWrapper component={TeacherMaterials} allowedRoles={['teacher', 'admin']} /></Route>
        <Route path="/teacher/students"><LayoutWrapper component={TeacherStudents} allowedRoles={['teacher', 'admin']} /></Route>
        <Route path="/teacher/progress"><LayoutWrapper component={TeacherProgress} allowedRoles={['teacher', 'admin']} /></Route>
        <Route path="/teacher/progress/:studentId"><LayoutWrapper component={TeacherProgressDetail} allowedRoles={['teacher', 'admin']} /></Route>
        <Route path="/teacher/quizzes"><LayoutWrapper component={TeacherQuizzes} allowedRoles={['teacher', 'admin']} /></Route>
        <Route path="/teacher/speaking-club"><LayoutWrapper component={TeacherSpeakingClub} allowedRoles={['teacher', 'admin']} /></Route>
        <Route path="/teacher/messages"><LayoutWrapper component={TeacherMessages} allowedRoles={['teacher', 'admin']} /></Route>

        {/* Admin Routes */}
        <Route path="/admin/companies"><LayoutWrapper component={AdminCompanies} allowedRoles={['admin']} /></Route>
        <Route path="/admin/users"><LayoutWrapper component={AdminUsers} allowedRoles={['admin']} /></Route>
        <Route path="/admin/support"><LayoutWrapper component={AdminSupport} allowedRoles={['admin']} /></Route>
        <Route path="/admin/vocab"><LayoutWrapper component={AdminVocab} allowedRoles={['admin']} /></Route>
        <Route path="/student/vocab-hub"><LayoutWrapper component={VocabHub} allowedRoles={['student', 'admin']} /></Route>
        <Route path="/admin/analytics"><LayoutWrapper component={AdminAnalytics} allowedRoles={['admin']} /></Route>
        <Route path="/admin/content-engine"><LayoutWrapper component={AdminContentEngine} allowedRoles={['admin']} /></Route>
        <Route path="/admin/teacher-applications"><LayoutWrapper component={AdminTeacherApps} allowedRoles={['admin']} /></Route>
        <Route path="/admin/ebooks"><LayoutWrapper component={AdminEbooks} allowedRoles={['admin']} /></Route>
        <Route path="/admin/ebooks/yeni"><LayoutWrapper component={AdminEbookForm} allowedRoles={['admin']} /></Route>
        <Route path="/admin/ebook-purchases"><LayoutWrapper component={AdminEbookPurchases} allowedRoles={['admin']} /></Route>
        <Route path="/admin/ebook-marketing"><LayoutWrapper component={AdminEbookMarketing} allowedRoles={['admin']} /></Route>
        <Route path="/admin/help-center"><LayoutWrapper component={AdminHelpCenter} allowedRoles={['admin']} /></Route>
        <Route path="/admin/reminders"><LayoutWrapper component={AdminReminders} allowedRoles={['admin']} /></Route>
        <Route path="/admin/tutor-lessons"><LayoutWrapper component={AdminTutorLessons} allowedRoles={['admin']} /></Route>
        <Route path="/admin/tutor-voice"><LayoutWrapper component={AdminTutorVoice} allowedRoles={['admin']} /></Route>
        <Route path="/admin/monitoring"><LayoutWrapper component={AdminMonitoring} allowedRoles={['admin']} /></Route>
        <Route path="/admin/ebook-waitlist"><LayoutWrapper component={AdminEbookMarketing} allowedRoles={['admin']} /></Route>
        <Route path="/admin/ebooks/:id"><LayoutWrapper component={AdminEbookForm} allowedRoles={['admin']} /></Route>
        {/* Marketing site kurs kataloğu (bireysel grup programları) */}
        <Route path="/admin/kurslar"><LayoutWrapper component={AdminMarketingCourses} allowedRoles={['admin']} /></Route>
        <Route path="/admin/kurslar/yeni"><LayoutWrapper component={AdminMarketingCourseForm} allowedRoles={['admin']} /></Route>
        <Route path="/admin/kurslar/:id"><LayoutWrapper component={AdminMarketingCourseForm} allowedRoles={['admin']} /></Route>
        <Route path="/admin/kurs-satislari"><LayoutWrapper component={AdminCourseOrders} allowedRoles={['admin']} /></Route>
        <Route path="/admin/teachers"><LayoutWrapper component={AdminTeachers} allowedRoles={['admin']} /></Route>
        <Route path="/admin/students"><LayoutWrapper component={AdminStudents} allowedRoles={['admin']} /></Route>
        <Route path="/admin/groups"><LayoutWrapper component={AdminGroups} allowedRoles={['admin']} /></Route>
        <Route path="/admin/courses"><LayoutWrapper component={AdminCourses} allowedRoles={['admin']} /></Route>
        <Route path="/admin/live-classes"><LayoutWrapper component={AdminLiveClasses} allowedRoles={['admin']} /></Route>
        <Route path="/admin/materials"><LayoutWrapper component={AdminMaterials} allowedRoles={['admin']} /></Route>
        <Route path="/admin/speaking-club"><LayoutWrapper component={AdminSpeakingClub} allowedRoles={['admin']} /></Route>
        <Route path="/admin/announcements"><LayoutWrapper component={Announcements} allowedRoles={['admin']} /></Route>
        <Route path="/admin/reports"><LayoutWrapper component={ProgressPage} allowedRoles={['admin']} /></Route>
        <Route path="/admin/meb-report"><LayoutWrapper component={MebReport} allowedRoles={['admin']} /></Route>
        <Route path="/admin/marketing"><LayoutWrapper component={AdminMarketing} allowedRoles={['admin']} /></Route>
        <Route path="/admin/web-analytics"><LayoutWrapper component={WebAnalytics} allowedRoles={['admin']} /></Route>
        <Route path="/admin/instagram-bot"><LayoutWrapper component={AdminInstagramBot} allowedRoles={['admin']} /></Route>
        <Route path="/admin/whatsapp-bot"><LayoutWrapper component={AdminWhatsAppBot} allowedRoles={['admin']} /></Route>
        <Route path="/admin/affiliates"><LayoutWrapper component={AdminAffiliates} allowedRoles={['admin']} /></Route>
        <Route path="/admin/coupons"><LayoutWrapper component={AdminCoupons} allowedRoles={['admin']} /></Route>
        <Route path="/admin/backups"><LayoutWrapper component={AdminBackups} allowedRoles={['admin']} /></Route>
        <Route path="/admin/smoke-tests"><LayoutWrapper component={AdminSmokeTests} allowedRoles={['admin']} /></Route>
        <Route path="/admin/bundles"><LayoutWrapper component={AdminBundles} allowedRoles={['admin']} /></Route>
        <Route path="/admin/faturalar"><LayoutWrapper component={AdminInvoices} allowedRoles={['admin']} /></Route>
        <Route path="/admin/mail-sablonlari"><LayoutWrapper component={AdminMailTemplates} allowedRoles={['admin']} /></Route>
        <Route path="/admin/medya"><LayoutWrapper component={AdminMedia} allowedRoles={['admin']} /></Route>
        <Route path="/admin/popuplar"><LayoutWrapper component={AdminPopups} allowedRoles={['admin']} /></Route>
        <Route path="/admin/ana-sayfa-bannerlari"><LayoutWrapper component={AdminHomeBanners} allowedRoles={['admin']} /></Route>
        <Route path="/admin/kampanyalar"><LayoutWrapper component={AdminCampaigns} allowedRoles={['admin']} /></Route>
        <Route path="/admin/kitap-pratikleri"><LayoutWrapper component={AdminEbookPractice} allowedRoles={['admin']} /></Route>
        <Route path="/admin/kitap-tanimla"><LayoutWrapper component={AdminEbookGrants} allowedRoles={['admin']} /></Route>
        <Route path="/admin/blog"><LayoutWrapper component={AdminBlog} allowedRoles={['admin']} /></Route>
        <Route path="/admin/outbound"><LayoutWrapper component={AdminOutbound} allowedRoles={['admin']} /></Route>
        <Route path="/admin/payments"><LayoutWrapper component={AdminPayments} allowedRoles={['admin']} /></Route>
        <Route path="/admin/demo"><LayoutWrapper component={AdminDemo} allowedRoles={['admin']} /></Route>
        <Route path="/admin/content"><LayoutWrapper component={AdminContent} allowedRoles={['admin']} /></Route>
        <Route path="/admin/scenes"><LayoutWrapper component={AdminScenes} allowedRoles={['admin']} /></Route>
        <Route path="/admin/content-envanteri"><LayoutWrapper component={AdminContentInventory} allowedRoles={['admin']} /></Route>
        <Route path="/admin/ai-icerik"><LayoutWrapper component={AdminAIContentGenerator} allowedRoles={['admin']} /></Route>
        <Route path="/admin/career"><LayoutWrapper component={AdminCareer} allowedRoles={['admin']} /></Route>
        <Route path="/kariyer"><LayoutWrapper component={CareerPage} allowedRoles={['student', 'admin', 'corporate']} /></Route>
        <Route path="/partner/apply"><LayoutWrapper component={PartnerApply} /></Route>
        <Route path="/partner"><LayoutWrapper component={Partner} /></Route>
        <Route path="/admin/chatbot"><LayoutWrapper component={AdminChatbotFaqs} allowedRoles={['admin']} /></Route>
        <Route path="/admin/modules"><LayoutWrapper component={AdminModules} allowedRoles={['admin']} /></Route>
        <Route path="/admin/subscriptions"><LayoutWrapper component={AdminSubscriptions} allowedRoles={['admin']} /></Route>

        {/* Corporate Routes */}
        <Route path="/corporate/dashboard"><LayoutWrapper component={CorporateDashboard} allowedRoles={['corporate', 'admin']} /></Route>
        <Route path="/corporate/students"><LayoutWrapper component={CorporateStudents} allowedRoles={['corporate', 'admin']} /></Route>
        <Route path="/corporate/reports"><LayoutWrapper component={CorporateReports} allowedRoles={['corporate', 'admin']} /></Route>
        <Route path="/corporate/ai-report"><LayoutWrapper component={CorporateAIReport} allowedRoles={['corporate', 'admin']} /></Route>

        <Route component={NotFound} />
      </Switch>
    </Suspense>
  );
}

function HeartbeatProvider({ children }: { children: ReactNode }) {
  const { user, isAuthenticated } = useAuth();
  const [location] = useLocation();

  useEffect(() => {
    if (!isAuthenticated || !user) return;

    const sendHeartbeat = () => {
      const token = localStorage.getItem("sphere_token");
      if (!token) return;
      fetch(`${API}/presence/heartbeat`, {
        method: "POST",
        headers: { "Authorization": `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          name: `${user.firstName || ""} ${user.lastName || ""}`.trim() || user.email,
          role: user.role,
          page: window.location.pathname,
        }),
      }).catch(() => {});
    };

    sendHeartbeat();
    const interval = setInterval(sendHeartbeat, 60_000);
    return () => clearInterval(interval);
  }, [isAuthenticated, user, location]);

  return <>{children}</>;
}

function App() {
  return (
    <ErrorBoundary>
      <StagingBanner />
      <QueryClientProvider client={queryClient}>
        <TooltipProvider>
          <WouterRouter base={import.meta.env.BASE_URL.replace(/\/$/, "")}>
            <AuthProvider>
              <SubscriptionProvider>
                <HeartbeatProvider>
                  <Router />
                  <InstallPrompt />
                </HeartbeatProvider>
              </SubscriptionProvider>
            </AuthProvider>
          </WouterRouter>
          <Toaster />
        </TooltipProvider>
      </QueryClientProvider>
    </ErrorBoundary>
  );
}

export default App;

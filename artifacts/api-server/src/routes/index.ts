import { Router, type IRouter } from "express";
import healthRouter from "./health";
import apiSpecRouter from "./api-spec";
import authRouter from "./auth";
import usersRouter from "./users";
import coursesRouter from "./courses";
import modulesRouter from "./modules";
import lessonsRouter from "./lessons";
import liveClassesRouter from "./live-classes";
import quizzesRouter from "./quizzes";
import progressRouter from "./progress";
import certificatesRouter from "./certificates";
import messagesRouter from "./messages";
import leaderboardRouter from "./leaderboard";
import dashboardRouter from "./dashboard";
import corporateRouter from "./corporate";
import adminCompaniesRouter from "./admin-companies";
import adminGroupsRouter from "./admin-groups";
import adminSpeakingClubsRouter from "./admin-speaking-clubs";
import adminAnalyticsRouter from "./admin-analytics";
import contentEngineRouter from "./content-engine";
import teacherRouter from "./teacher";
import quizImportRouter from "./quiz-import";
import studentRouter from "./student";
import forumRouter from "./forum";
import materialsRouter from "./materials";
import pronunciationRouter from "./pronunciation";
import writingRouter from "./writing";
import marketingRouter from "./marketing";
import outreachRouter from "./outreach";
import outboundRouter from "./outbound";
import adminPaymentsRouter from "./admin-payments";
import chatbotRouter from "./chatbot";
import chatbotEmbedRouter from "./chatbot-embed";
import activityRouter from "./activity";
import featureSettingsRouter from "./feature-settings";
import vocabGameRouter from "./vocab-game";
import grammarCoachRouter from "./grammar-coach";
import placementTestRouter from "./placement-test";
import simulationRouter from "./simulation";
import presenceRouter from "./presence";
import notificationsRouter from "./notifications";
import interviewRouter from "./interview";
import presentationRouter from "./presentation";
import aiQuizRouter from "./ai-quiz";
import tutorRouter from "./tutor";
import tutorLessonsRouter from "./tutor-lessons";
import adminTutorLessonsRouter from "./admin-tutor-lessons";
import learningPathRouter from "./learning-path";
import corporateAiReportRouter from "./corporate-ai-report";
import levelExamsRouter from "./level-exams";
import subscriptionRouter from "./subscription";
import adminSubscriptionsRouter from "./admin-subscriptions";
import paymentRouter from "./payment";
import internalPaymentRouter from "./internal-payment";
import teacherApplicationsRouter from "./teacher-applications";
import ebooksRouter from "./ebooks";
import adminEbooksRouter from "./admin-ebooks";
import adminEbookPurchasesRouter from "./admin-ebook-purchases";
import ebookPurchaseRouter from "./ebook-purchase";
import ebookMarketingRouter from "./ebook-marketing";
import helpCenterRouter from "./help-center";
import adminEbookMarketingRouter from "./admin-ebook-marketing";
import adminMonitoringRouter from "./admin-monitoring";
import cartRouter from "./cart";
import scenesRouter from "./scenes";
import webAnalyticsRouter from "./web-analytics";
import accountSetupRouter from "./account-setup";
import instagramWebhookRouter from "./instagram-webhook";
import adminInstagramBotRouter from "./admin-instagram-bot";
import whatsappWebhookRouter from "./whatsapp-webhook";
import adminWhatsappBotRouter from "./admin-whatsapp-bot";
import affiliateRouter from "./affiliate";
import adminAffiliatesRouter from "./admin-affiliates";
import couponsRouter from "./coupons";
import adminBackupsRouter from "./admin-backups";
import adminSmokeTestsRouter from "./admin-smoke-tests";
import adminNotificationsTestRouter from "./admin-notifications-test";
import adminEbookHealthRouter from "./admin-ebook-health";
import bundlesRouter from "./bundles";
import adminBundlesRouter from "./admin-bundles";
import adminInvoicesRouter from "./admin-invoices";
import metaCatalogFeedRouter from "./meta-catalog-feed";
import adminMailTemplatesRouter from "./admin-mail-templates";
import mailAssetsRouter from "./mail-assets";
import sitePopupsRouter from "./site-popups";
import myEbooksRouter from "./my-ebooks";
import myEbookPracticeRouter from "./my-ebook-practice";
import adminEbookPracticeRouter from "./admin-ebook-practice";
import adminEbookGrantsRouter from "./admin-ebook-grants";
import blogPostsRouter from "./blog-posts";
import homeworkRouter from "./homework";
import lessonLogsRouter from "./lesson-logs";
import campaignsRouter from "./campaigns";
import homeBannersRouter from "./home-banners";
import demoRouter from "./demo";
import adminContentArticlesRouter from "./admin-content-articles";
import adminContentInventoryRouter from "./admin-content-inventory";
import adminAiContentRouter from "./admin-ai-content";
import onboardingRouter from "./onboarding";
import todayTaskRouter from "./today-task";
import streakRouter from "./streak";
import businessCardsRouter from "./business-cards";
import notificationsRemindersRouter from "./notifications-reminders";
import notificationsPrefsRouter from "./notifications-prefs";
import streakDecrementRouter from "./streak-decrement";
import referralsRouter from "./referrals";
import learningMapRouter from "./learning-map";
import rewardsRouter from "./rewards";
import pushNotificationsRouter from "./push-notifications";
import contentArticlesRouter from "./content-articles";
import myReportRouter from "./my-report";
import dictionaryRouter from "./dictionary";
import adminScenesRouter from "./admin-scenes";
import adminCareerRouter from "./admin-career";
import dailyWordRouter from "./daily-word";
import courseOrdersRouter from "./course-orders";
import supportRouter from "./support";
import vocabRouter from "./vocab";
import journeyRouter from "./journey";
import { requireSubscription } from "../middlewares/require-subscription";
import { authMiddleware } from "../middlewares/auth";

const proGuard = [authMiddleware, requireSubscription];

const router: IRouter = Router();

router.use(healthRouter);
router.use(helpCenterRouter); // public /help/* — auth zincirinden önce
router.use(apiSpecRouter);
router.use(authRouter);
router.use(corporateRouter);
router.use(supportRouter);
router.use(vocabRouter);
router.use(journeyRouter);
router.use(adminCompaniesRouter);
router.use(adminGroupsRouter);
router.use(adminSpeakingClubsRouter);
router.use(adminAnalyticsRouter);
router.use(contentEngineRouter);
router.use(teacherRouter);
router.use(quizImportRouter);
router.use(studentRouter);
router.use(forumRouter);
router.use(usersRouter);
router.use(coursesRouter);
router.use(modulesRouter);
router.use(lessonsRouter);
router.use(liveClassesRouter);
router.use(quizzesRouter);
router.use(progressRouter);
router.use(certificatesRouter);
router.use(messagesRouter);
router.use(leaderboardRouter);
router.use(dashboardRouter);
router.use(materialsRouter);
router.use(subscriptionRouter);
router.use(adminSubscriptionsRouter);
router.use("/payment", paymentRouter);
router.use(internalPaymentRouter);
router.use(teacherApplicationsRouter);
// ebookPurchaseRouter'ı ebooksRouter'dan ÖNCE mount et — /ebooks/download
// path'i ebooksRouter'ın /ebooks/:slug route'una yakalanmasın diye
router.use(ebookPurchaseRouter);
// Cart router — /internal/cart/pre-create, /internal/cart/activate, /order/:orderId
// ebooksRouter'dan ÖNCE mount — /order/:orderId path'i kimseye yakalanmasın
router.use(cartRouter);
// /ebook-marketing/* — ebooksRouter'ın /ebooks/:slug'ına çakışmaz ama netlik için önce
router.use(ebookMarketingRouter);
router.use(adminEbookMarketingRouter);
router.use(adminMonitoringRouter);
router.use(ebooksRouter);
// Health check + smoke + bildirim test gibi spesifik admin endpoint'leri,
// adminEbooks'tan ÖNCE mount edilmeli — :id parametresi non-numeric path'leri yakalar
router.use(adminEbookHealthRouter);
// Bundles — /bundles/featured spesifik route + /admin/bundles CRUD
// bundlesRouter'ı ebooksRouter'dan ÖNCE mount edelim ki /bundles/:slug slug
// route'una yakalanmasın diye reserved guard'ı zaten var ama order da önemli
router.use(bundlesRouter);
router.use(adminBundlesRouter);
router.use(adminInvoicesRouter);
router.use(metaCatalogFeedRouter);
router.use(adminMailTemplatesRouter);
router.use(mailAssetsRouter);
router.use(sitePopupsRouter); // www pop-up'ları + bülten (public + admin)
router.use(myEbooksRouter); // Kitaplarım (e-kitap alıcısı ↔ hesap)
router.use(myEbookPracticeRouter); // Kitaplarım → kartlar, mini test, AI koç
router.use(blogPostsRouter); // Blog yazıları (admin + www için herkese açık liste)
router.use(lessonLogsRouter); // Ders günlüğü: eğitmenin özel ders kayıtları (yalnızca eğitmen + yönetici görür)
router.use(homeworkRouter); // Ödevler: eğitmen PDF yükler → form → öğrenci doldurur → eğitmene PDF + e-posta
router.use(adminEbookGrantsRouter); // Admin: öğrenciye e-kitap tanımlama
router.use(adminEbookPracticeRouter); // Kitap pratikleri: AI çıkarımı + admin onayı
router.use(campaignsRouter); // Kampanyalar: motor, teklif, admin
router.use(homeBannersRouter); // www ana sayfa slaytları
router.use(demoRouter);
router.use(adminContentArticlesRouter);
router.use(adminContentInventoryRouter);
router.use(adminAiContentRouter);
router.use(onboardingRouter);
router.use(todayTaskRouter);
router.use(streakRouter);
router.use(businessCardsRouter);
router.use(notificationsRemindersRouter);
router.use(notificationsPrefsRouter);
router.use(streakDecrementRouter);
router.use(referralsRouter);
router.use(learningMapRouter);
router.use(rewardsRouter);
router.use(pushNotificationsRouter);
router.use(contentArticlesRouter);
router.use(myReportRouter);
router.use(dictionaryRouter);
router.use(adminScenesRouter);
router.use(adminCareerRouter);
router.use(dailyWordRouter);
router.use(courseOrdersRouter);
router.use(adminEbooksRouter);
router.use(adminEbookPurchasesRouter);
router.use(webAnalyticsRouter);
router.use(accountSetupRouter);
router.use(instagramWebhookRouter);
router.use(adminInstagramBotRouter);
router.use(whatsappWebhookRouter);
router.use(adminWhatsappBotRouter);
router.use(affiliateRouter);
router.use(adminAffiliatesRouter);
router.use(couponsRouter);
router.use(adminBackupsRouter);
router.use(adminSmokeTestsRouter);
router.use(adminNotificationsTestRouter);
router.use(adminEbookHealthRouter);
// PUBLIC (kendi auth'unu yapan) router'lar — proGuard'dan ÖNCE mount et
// Çünkü router.use(proGuard, X) path-less mount'tur ve middleware HER request'te
// çalışır; chatbot /chat'e ulaşmadan önce requireSubscription 401 atıyordu.
router.use(marketingRouter);
router.use(outreachRouter);
router.use(outboundRouter);
router.use(adminPaymentsRouter);
router.use(chatbotRouter);
router.use(chatbotEmbedRouter);
// Speaking role-play sahneleri — authMiddleware endpoint bazında + free tier quota
router.use(scenesRouter);
router.use(activityRouter);
router.use(featureSettingsRouter);
router.use(placementTestRouter);
router.use(presenceRouter);
router.use(notificationsRouter);
router.use(corporateAiReportRouter);
router.use(levelExamsRouter);
router.use(adminTutorLessonsRouter); // admin — proGuard'dan önce

// PRO (login + abonelik) router'lar — EN SONA, path-less proGuard mount'ları
router.use(proGuard, pronunciationRouter);
router.use(proGuard, writingRouter);
router.use(proGuard, vocabGameRouter);
router.use(proGuard, grammarCoachRouter);
router.use(proGuard, simulationRouter);
router.use(proGuard, interviewRouter);
router.use(proGuard, presentationRouter);
router.use(proGuard, aiQuizRouter);
router.use(proGuard, tutorRouter);
router.use(proGuard, tutorLessonsRouter); // Lara ile Ders
router.use(proGuard, learningPathRouter);

export default router;

import { ComponentLoader } from 'adminjs'

const componentLoader = new ComponentLoader()

export const Components = {
  Reports: componentLoader.add('Reports', './components/reports.jsx'),
  Monitoring: componentLoader.add('Monitoring', './components/monitoring.jsx'),
  Dashboard: componentLoader.add('Dashboard', './components/dashboard.jsx'),
  ProductEdit: componentLoader.add('ProductEdit', './components/product-edit.jsx'),
  CategoryEdit: componentLoader.add('CategoryEdit', './components/category-edit.jsx'),
  CmsList: componentLoader.add('CmsList', './components/cms-list.jsx'),
  ReviewEdit: componentLoader.add('ReviewEdit', './components/review-edit.jsx'),
  BlogEdit: componentLoader.add('BlogEdit', './components/blog-edit.jsx'),
  SocialLinks: componentLoader.add('SocialLinks', './components/social-links.jsx'),
  SettingsEdit: componentLoader.add('SettingsEdit', './components/settings-edit.jsx'),
  AppReleaseEdit: componentLoader.add('AppReleaseEdit', './components/app-release-edit.jsx'),
  AppDownloadQr: componentLoader.add('AppDownloadQr', './components/app-download-qr.jsx'),
  CouponEdit: componentLoader.add('CouponEdit', './components/coupon-edit.jsx'),
  OrderDetail: componentLoader.add('OrderDetail', './components/order-detail.jsx'),
  ChangePassword: componentLoader.add('ChangePassword', './components/change-password.jsx'),
  PartnerEdit: componentLoader.add('PartnerEdit', './components/partner-edit.jsx'),
  PincodeEdit: componentLoader.add('PincodeEdit', './components/pincode-edit.jsx'),
  StatusToggle: componentLoader.add('StatusToggle', './components/status-toggle.jsx'),
  CustomerEdit: componentLoader.add('CustomerEdit', './components/customer-edit.jsx'),
  CustomerOrders: componentLoader.add('CustomerOrders', './components/customer-orders.jsx'),
  CustomerCart: componentLoader.add('CustomerCart', './components/customer-cart.jsx'),
  TeamEdit: componentLoader.add('TeamEdit', './components/team-edit.jsx'),
  MediaLibrary: componentLoader.add('MediaLibrary', './components/media-library.jsx'),
  TaxEdit: componentLoader.add('TaxEdit', './components/tax-edit.jsx'),
  RazorpayPaymentId: componentLoader.add('RazorpayPaymentId', './components/razorpay-payment-id.jsx'),
  OrderListBadge: componentLoader.add('OrderListBadge', './components/order-list-badges.jsx'),
  HomeBuilder: componentLoader.add('HomeBuilder', './components/home-builder/HomeBuilder.jsx'),
  WelcomeScreen: componentLoader.add('WelcomeScreen', './components/welcome-screen.jsx'),
}

componentLoader.override('Login', './components/login.jsx')
componentLoader.override('ActionHeader', './components/action-header.jsx')
componentLoader.override('DefaultRichtextEditProperty', './components/richtext-edit.jsx')
componentLoader.override('SidebarResourceSection', './components/sidebar-dashboard.jsx')
componentLoader.override('SidebarPages', './components/sidebar-pages.jsx')
componentLoader.override('SidebarBranding', './components/sidebar-logo.jsx')
componentLoader.override('RecordsTable', './components/records-table.jsx')
componentLoader.override('RecordsTableHeader', './components/records-table-header.jsx')

export default componentLoader

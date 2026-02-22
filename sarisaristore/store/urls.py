"""
================================================================================
 urls.py — Updated with Category API routes
================================================================================
"""

from django.urls import path
from . import views

urlpatterns = [

    # ── Auth & Dashboard ──────────────────────────────────────────────────
    path('',           views.login_view,    name='login'),
    path('dashboard/', views.dashboard_view, name='dashboard'),
    path('logout/',    views.logout_view,    name='logout'),

    # ── Legacy Accumulated Totals ─────────────────────────────────────────
    path('api/accumulated-totals/', views.accumulated_totals, name='accumulated-totals'),

    # ── Category API  ← NEW ───────────────────────────────────────────────
    path('api/categories/',         views.category_list,   name='category-list'),
    path('api/categories/<int:pk>/', views.category_detail, name='category-detail'),

    # ── Product API ───────────────────────────────────────────────────────
    path('api/products/',           views.product_list,   name='product-list'),
    path('api/products/<int:pk>/',  views.product_detail, name='product-detail'),

    # ── Sales API ─────────────────────────────────────────────────────────
    path('api/sales/',        views.sale_list,    name='sale-list'),
    path('api/sales/clear/',  views.sale_clear_all, name='sale-clear'),

    # ── Debtor API ────────────────────────────────────────────────────────
    path('api/debtors/',               views.debtor_list,            name='debtor-list'),
    path('api/debtors/clear-paid/',    views.clear_paid_debtors,     name='clear-paid-debtors'),
    path('api/debtors/auto-cleanup/',  views.auto_cleanup_paid_debtors, name='auto-cleanup-paid-debtors'),
    path('api/debtors/<int:pk>/',      views.debtor_detail,           name='debtor-detail'),

    # ── Settings API ──────────────────────────────────────────────────────
    path('api/get-settings/',  views.get_settings,  name='get-settings'),
    path('api/save-settings/', views.save_settings, name='save-settings'),

    # ── Period Totals API ─────────────────────────────────────────────────
    path('api/period-totals/',  views.period_totals,  name='period-totals'),
    path('api/update-periods/', views.update_periods, name='update-periods'),

    # ── Calendar API ──────────────────────────────────────────────────────
    path('api/calendar/',                  views.calendar_data,   name='calendar-data'),
    path('api/calendar/generate/',         views.generate_summary, name='generate-summary'),
    path('api/calendar/cleanup/',          views.cleanup_old_data, name='cleanup-old-data'),
    path('api/calendar/<str:date_str>/',   views.date_details,     name='date-details'),

    # ── Transaction Cleanup API ───────────────────────────────────────────
    path('api/transactions/cleanup-old/', views.cleanup_old_transactions, name='cleanup-old-transactions'),
]
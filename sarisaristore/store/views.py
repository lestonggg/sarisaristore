"""
================================================================================
 views.py — UPDATED with Category Management
================================================================================

 CHANGES:
  - Added category_list  GET/POST  /api/categories/
  - Added category_detail GET/PUT/DELETE  /api/categories/<pk>/
    DELETE accepts optional JSON body: { "reassign_to": "slug" }
    or { "delete_products": true }
  - category_list auto-seeds the 7 defaults on first GET if table is empty.
================================================================================
"""

from django.core.cache import cache
from django.http import JsonResponse
from django.shortcuts import render, redirect
from django.contrib.auth import authenticate, login as auth_login, logout as auth_logout
from django.contrib.auth.decorators import login_required
from django.contrib import messages
from django.views.decorators.csrf import csrf_exempt, ensure_csrf_cookie
from django.db.models import Sum, Count, F
from django.db.models.functions import Coalesce, TruncDate
from decimal import Decimal
import json
from datetime import datetime, timedelta, time
from django.utils import timezone

from rest_framework import status
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from .models import (
    Category, Product, Sale, SaleItem,
    Debtor, DebtorItem, StoreSettings, DailySummary, PeriodTotals,
)
from .serializers import (
    CategorySerializer, ProductSerializer, SaleSerializer, DebtorSerializer,
    DailySummarySerializer, PeriodTotalsSerializer,
)


# =============================================================================
#  1. AUTH VIEWS
# =============================================================================

def login_view(request):
    if request.user.is_authenticated:
        return redirect('dashboard')
    if request.method == 'POST':
        username    = request.POST.get('username')
        password    = request.POST.get('password')
        access_code = request.POST.get('access_code')
        user        = authenticate(request, username=username, password=password)
        if user is not None and access_code == "123456":
            auth_login(request, user)
            return redirect('dashboard')
        messages.error(request, "Invalid credentials or access code.")
    return render(request, 'admin_login.html')


def logout_view(request):
    auth_logout(request)
    return redirect('login')


@login_required(login_url='login')
@ensure_csrf_cookie
def dashboard_view(request):
    return render(request, 'dashboard.html')


# =============================================================================
#  2. SETTINGS API
# =============================================================================

@api_view(['GET'])
@permission_classes([IsAuthenticated])
def get_settings(request):
    settings = StoreSettings.load()
    try:
        change_history = json.loads(settings.change_history or '[]')
        if not isinstance(change_history, list):
            change_history = []
    except (json.JSONDecodeError, TypeError):
        change_history = []
    return JsonResponse({
        'profitMargin':  float(settings.profit_margin),
        'lowStockLimit': settings.low_stock_limit,
        'theme':         settings.theme,
        'debtSurcharge': float(settings.debt_surcharge),
        'changeHistory': change_history,
    })


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def save_settings(request):
    try:
        data     = request.data
        settings = StoreSettings.load()
        settings.profit_margin   = data.get('profitMargin',  settings.profit_margin)
        settings.low_stock_limit = data.get('lowStockLimit', settings.low_stock_limit)
        settings.theme           = data.get('theme',         settings.theme)
        settings.debt_surcharge  = data.get('debtSurcharge', settings.debt_surcharge)
        incoming_history = data.get('changeHistory', None)
        if incoming_history is not None and isinstance(incoming_history, list):
            settings.change_history = json.dumps(incoming_history[-10:])
        settings.save()
        try:
            saved_history = json.loads(settings.change_history or '[]')
        except (json.JSONDecodeError, TypeError):
            saved_history = []
        return Response({
            'status':        'success',
            'profitMargin':  float(settings.profit_margin),
            'lowStockLimit': settings.low_stock_limit,
            'theme':         settings.theme,
            'debtSurcharge': float(settings.debt_surcharge),
            'changeHistory': saved_history,
        }, status=status.HTTP_200_OK)
    except Exception as e:
        return Response({'status': 'error', 'message': str(e)}, status=status.HTTP_400_BAD_REQUEST)


# =============================================================================
#  3. CATEGORY API  ← NEW
# =============================================================================

@api_view(['GET', 'POST'])
@permission_classes([IsAuthenticated])
def category_list(request):
    """
    GET  — Return all categories ordered by `order` then `name`.
           Auto-seeds the 7 defaults if the table is empty (first run).
    POST — Create a new custom category.
           Accepts: { name, icon?, color? }
           slug is auto-generated from name; order defaults to 100+.
    """
    if request.method == 'GET':
        # Auto-seed defaults on first call
        if not Category.objects.exists():
            Category.seed_defaults()

        categories = Category.objects.all()
        serializer = CategorySerializer(categories, many=True)
        return Response(serializer.data)

    elif request.method == 'POST':
        data = request.data.copy() if hasattr(request.data, 'copy') else dict(request.data)

        # Auto-generate slug from name if not provided
        name = data.get('name', '').strip()
        if not name:
            return Response({'error': 'Category name is required.'}, status=status.HTTP_400_BAD_REQUEST)

        if 'slug' not in data or not data['slug']:
            data['slug'] = Category.generate_unique_slug(name)

        # Auto-assign color if not provided
        if 'color' not in data or not data['color']:
            data['color'] = Category.next_auto_color()

        # Custom categories always start at order 100+
        if 'order' not in data:
            max_order = Category.objects.filter(is_default=False).aggregate(
                m=__import__('django.db.models', fromlist=['Max']).Max('order')
            )['m'] or 99
            data['order'] = max_order + 1

        data['is_default'] = False

        serializer = CategorySerializer(data=data)
        if serializer.is_valid():
            serializer.save()
            return Response(serializer.data, status=status.HTTP_201_CREATED)
        return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)


@api_view(['GET', 'PUT', 'DELETE'])
@permission_classes([IsAuthenticated])
def category_detail(request, pk):
    """
    GET    — Return a single category.
    PUT    — Update name, icon, or color of a category.
             slug is NOT updatable (would orphan products).
    DELETE — Delete a category.
             Optional JSON body:
               { "reassign_to": "other_slug" }  → reassign products first
               { "delete_products": true }       → delete products too
             If neither is supplied, products are left orphaned (category
             string no longer matches any Category row).
    """
    try:
        category = Category.objects.get(pk=pk)
    except Category.DoesNotExist:
        return Response({'error': 'Category not found.'}, status=status.HTTP_404_NOT_FOUND)

    if request.method == 'GET':
        serializer = CategorySerializer(category)
        return Response(serializer.data)

    elif request.method == 'PUT':
        # Only allow updating display fields, not slug (would break product references)
        allowed_fields = {'name', 'icon', 'color', 'order'}
        data = {k: v for k, v in request.data.items() if k in allowed_fields}
        serializer = CategorySerializer(category, data=data, partial=True)
        if serializer.is_valid():
            serializer.save()
            return Response(serializer.data)
        return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)

    elif request.method == 'DELETE':
        old_slug       = category.slug
        reassign_to    = request.data.get('reassign_to',    None)
        delete_products= request.data.get('delete_products', False)

        if reassign_to:
            # Validate that the target category exists
            if not Category.objects.filter(slug=reassign_to).exists():
                return Response(
                    {'error': f'Target category "{reassign_to}" does not exist.'},
                    status=status.HTTP_400_BAD_REQUEST
                )
            Product.objects.filter(category=old_slug).update(category=reassign_to)
        elif delete_products:
            Product.objects.filter(category=old_slug).delete()
        # else: leave products orphaned (they retain the old slug string)

        product_count = Product.objects.filter(category=old_slug).count()
        category.delete()

        return Response({
            'message':       f'Category "{old_slug}" deleted.',
            'products_left': product_count,   # 0 unless orphaned
        }, status=status.HTTP_200_OK)


# =============================================================================
#  4. PRODUCT API
# =============================================================================

@api_view(['GET', 'POST'])
@permission_classes([IsAuthenticated])
def product_list(request):
    if request.method == 'GET':
        products = Product.objects.all()
        return Response(ProductSerializer(products, many=True).data)
    elif request.method == 'POST':
        serializer = ProductSerializer(data=request.data)
        if serializer.is_valid():
            serializer.save()
            return Response(serializer.data, status=status.HTTP_201_CREATED)
        return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)


@api_view(['GET', 'PUT', 'DELETE'])
@permission_classes([IsAuthenticated])
def product_detail(request, pk):
    try:
        product = Product.objects.get(pk=pk)
    except Product.DoesNotExist:
        return Response({'error': 'Product not found'}, status=status.HTTP_404_NOT_FOUND)

    if request.method == 'GET':
        return Response(ProductSerializer(product).data)
    elif request.method == 'PUT':
        serializer = ProductSerializer(product, data=request.data)
        if serializer.is_valid():
            serializer.save()
            return Response(serializer.data)
        return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)
    elif request.method == 'DELETE':
        product.delete()
        return Response({'message': 'Product deleted'}, status=status.HTTP_204_NO_CONTENT)


# =============================================================================
#  5. SALES API
# =============================================================================

@api_view(['GET', 'POST'])
@permission_classes([IsAuthenticated])
def sale_list(request):
    if request.method == 'GET':
        return Response(SaleSerializer(Sale.objects.all().order_by('-date'), many=True).data)
    elif request.method == 'POST':
        data = request.data.copy()
        if 'user' not in data:
            data['user'] = request.user.id
        serializer = SaleSerializer(data=data)
        if serializer.is_valid():
            serializer.save()
            return Response(serializer.data, status=status.HTTP_201_CREATED)
        return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)


@api_view(['DELETE'])
@permission_classes([IsAuthenticated])
def sale_clear_all(request):
    Sale.objects.all().delete()
    return Response({'message': 'All sales cleared'}, status=status.HTTP_200_OK)


# =============================================================================
#  6. DEBTOR API
# =============================================================================

@api_view(['GET', 'POST'])
@permission_classes([IsAuthenticated])
def debtor_list(request):
    if request.method == 'GET':
        return Response(DebtorSerializer(Debtor.objects.all(), many=True).data)
    elif request.method == 'POST':
        serializer = DebtorSerializer(data=request.data)
        if serializer.is_valid():
            serializer.save()
            return Response(serializer.data, status=status.HTTP_201_CREATED)
        return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)


@api_view(['GET', 'PUT', 'DELETE'])
@permission_classes([IsAuthenticated])
def debtor_detail(request, pk):
    try:
        debtor = Debtor.objects.get(pk=pk)
    except Debtor.DoesNotExist:
        return Response({'error': 'Debtor not found'}, status=status.HTTP_404_NOT_FOUND)

    if request.method == 'GET':
        return Response(DebtorSerializer(debtor).data)
    elif request.method == 'PUT':
        serializer = DebtorSerializer(debtor, data=request.data)
        if serializer.is_valid():
            serializer.save()
            return Response(serializer.data)
        return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)
    elif request.method == 'DELETE':
        debtor.delete()
        return Response({'message': 'Debtor deleted'}, status=status.HTTP_204_NO_CONTENT)


@api_view(['DELETE'])
@permission_classes([IsAuthenticated])
def clear_paid_debtors(request):
    paid = Debtor.objects.filter(paid=True)
    count = paid.count()
    paid.delete()
    return Response({'message': f'{count} paid debtors cleared', 'count': count})


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def auto_cleanup_paid_debtors(request):
    cutoff   = timezone.now() - timedelta(days=7)
    old_paid = Debtor.objects.filter(paid=True, date_paid__lte=cutoff)
    count    = old_paid.count()
    if count > 0:
        old_paid.delete()
    return Response({'message': f'{count} old paid debtors auto-deleted', 'count': count})


# =============================================================================
#  7. ACCUMULATED TOTALS API
# =============================================================================

@api_view(['GET', 'POST'])
@permission_classes([IsAuthenticated])
def accumulated_totals(request):
    if request.method == 'GET':
        return Response({
            'accumulated_revenue': float(cache.get('accumulated_revenue', 0.0)),
            'accumulated_profit':  float(cache.get('accumulated_profit',  0.0)),
            'last_cleared':        cache.get('last_cleared', None),
        })
    elif request.method == 'POST':
        revenue = float(request.data.get('accumulated_revenue', 0))
        profit  = float(request.data.get('accumulated_profit',  0))
        cache.set('accumulated_revenue', revenue, None)
        cache.set('accumulated_profit',  profit,  None)
        cache.set('last_cleared', request.data.get('last_cleared'))
        return Response({'accumulated_revenue': revenue, 'accumulated_profit': profit})


# =============================================================================
#  8. PERIOD TOTALS API
# =============================================================================

@api_view(['GET'])
@permission_classes([IsAuthenticated])
def period_totals(request):
    try:
        now   = timezone.now()
        today = now.date()
        today_start = timezone.make_aware(datetime.combine(today, time.min))
        today_end   = timezone.make_aware(datetime.combine(today, time.max))

        def get_period_data(start_date, end_date):
            start_dt = timezone.make_aware(datetime.combine(start_date, time.min))
            end_dt   = timezone.make_aware(datetime.combine(end_date,   time.max))
            sales    = Sale.objects.filter(date__gte=start_dt, date__lte=end_dt)
            if sales.exists():
                return (sum(float(s.total)  for s in sales),
                        sum(float(s.profit) for s in sales),
                        sales.count())
            summaries = DailySummary.objects.filter(date__gte=start_date, date__lte=end_date)
            if summaries.exists():
                return (sum(float(s.total_revenue) for s in summaries),
                        sum(float(s.total_profit)  for s in summaries),
                        sum(s.transaction_count    for s in summaries))
            return 0, 0, 0

        today_revenue, today_profit, today_count = get_period_data(today, today)
        if today_count == 0:
            try:
                pt = PeriodTotals.objects.get(period_type='today')
                if pt.period_start == today:
                    today_revenue, today_profit, today_count = float(pt.revenue), float(pt.profit), pt.sales_count
            except PeriodTotals.DoesNotExist:
                pass

        yesterday = today - timedelta(days=1)
        y_revenue, y_profit, y_count = get_period_data(yesterday, yesterday)

        weekday = today.weekday()
        if weekday == 6:
            last_saturday = today - timedelta(days=1)
        else:
            days_back = (weekday + 2) % 7 or 7
            last_saturday = today - timedelta(days=days_back)
        last_week_sunday   = last_saturday - timedelta(days=6)
        vis_w_start        = last_saturday + timedelta(days=1)
        vis_w_end          = vis_w_start   + timedelta(days=7)
        is_vis_w           = vis_w_start <= today < vis_w_end
        w_rev, w_prof, w_cnt = get_period_data(last_week_sunday, last_saturday)

        last_month_end   = today.replace(day=1) - timedelta(days=1)
        last_month_start = last_month_end.replace(day=1)
        vis_m_start      = today.replace(day=1)
        vis_m_end        = datetime(today.year + 1 if today.month == 12 else today.year,
                                    1 if today.month == 12 else today.month + 1, 1).date()
        is_vis_m         = vis_m_start <= today < vis_m_end
        m_rev, m_prof, m_cnt = get_period_data(last_month_start, last_month_end)

        last_year        = today.year - 1
        ly_start         = datetime(last_year, 1,  1).date()
        ly_end           = datetime(last_year, 12, 31).date()
        vis_y_start      = datetime(today.year,     1, 1).date()
        vis_y_end        = datetime(today.year + 1, 1, 1).date()
        is_vis_y         = vis_y_start <= today < vis_y_end
        y2_rev, y2_prof, y2_cnt = get_period_data(ly_start, ly_end)

        return Response({
            'today':      {'revenue': today_revenue, 'profit': today_profit, 'sales_count': today_count,
                           'has_data': today_count > 0, 'period_start': today_start.isoformat(),
                           'period_end': today_end.isoformat()},
            'yesterday':  {'revenue': y_revenue, 'profit': y_profit, 'sales_count': y_count,
                           'has_data': y_count > 0, 'period_start': yesterday.isoformat(),
                           'period_end': yesterday.isoformat()},
            'last_week':  {'revenue': w_rev if is_vis_w else 0, 'profit': w_prof if is_vis_w else 0,
                           'sales_count': w_cnt if is_vis_w else 0, 'has_data': w_cnt > 0 and is_vis_w,
                           'period_start': last_week_sunday.isoformat() if w_cnt else None,
                           'period_end': last_saturday.isoformat() if w_cnt else None,
                           'visibility_start': vis_w_start.isoformat(), 'visibility_end': vis_w_end.isoformat()},
            'last_month': {'revenue': m_rev if is_vis_m else 0, 'profit': m_prof if is_vis_m else 0,
                           'sales_count': m_cnt if is_vis_m else 0, 'has_data': m_cnt > 0 and is_vis_m,
                           'period_start': last_month_start.isoformat() if m_cnt else None,
                           'period_end': last_month_end.isoformat() if m_cnt else None,
                           'visibility_start': vis_m_start.isoformat(), 'visibility_end': vis_m_end.isoformat()},
            'last_year':  {'revenue': y2_rev if is_vis_y else 0, 'profit': y2_prof if is_vis_y else 0,
                           'sales_count': y2_cnt if is_vis_y else 0, 'has_data': y2_cnt > 0 and is_vis_y,
                           'period_start': ly_start.isoformat() if y2_cnt else None,
                           'period_end': ly_end.isoformat() if y2_cnt else None,
                           'visibility_start': vis_y_start.isoformat(), 'visibility_end': vis_y_end.isoformat()},
        })
    except Exception as e:
        import traceback; traceback.print_exc()
        return Response({'error': str(e)}, status=status.HTTP_400_BAD_REQUEST)


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def update_periods(request):
    try:
        now       = timezone.now()
        today     = now.date()
        yesterday = today - timedelta(days=1)

        def _sales_for(start, end):
            s = Sale.objects.filter(
                date__gte=timezone.make_aware(datetime.combine(start, time.min)),
                date__lte=timezone.make_aware(datetime.combine(end,   time.max))
            )
            return sum(float(x.total) for x in s), sum(float(x.profit) for x in s), s.count()

        rev, prof, cnt = _sales_for(yesterday, yesterday)
        PeriodTotals.objects.update_or_create(period_type='yesterday',
            defaults={'revenue': rev, 'profit': prof, 'sales_count': cnt,
                      'period_start': yesterday, 'period_end': yesterday})

        if today.weekday() == 6:
            ls = today - timedelta(days=1)
            rev, prof, cnt = _sales_for(ls - timedelta(days=6), ls)
            PeriodTotals.objects.update_or_create(period_type='last_week',
                defaults={'revenue': rev, 'profit': prof, 'sales_count': cnt,
                          'period_start': ls - timedelta(days=6), 'period_end': ls})

        if today.day == 1:
            lme = today - timedelta(days=1)
            rev, prof, cnt = _sales_for(lme.replace(day=1), lme)
            PeriodTotals.objects.update_or_create(period_type='last_month',
                defaults={'revenue': rev, 'profit': prof, 'sales_count': cnt,
                          'period_start': lme.replace(day=1), 'period_end': lme})

        if today.month == 1 and today.day == 1:
            ly = today.year - 1
            rev, prof, cnt = _sales_for(datetime(ly, 1, 1).date(), datetime(ly, 12, 31).date())
            PeriodTotals.objects.update_or_create(period_type='last_year',
                defaults={'revenue': rev, 'profit': prof, 'sales_count': cnt,
                          'period_start': datetime(ly, 1, 1).date(),
                          'period_end': datetime(ly, 12, 31).date()})

        return Response({'message': 'Period totals updated successfully', 'updated_at': now.isoformat()})
    except Exception as e:
        import traceback; traceback.print_exc()
        return Response({'error': str(e)}, status=status.HTTP_400_BAD_REQUEST)


# =============================================================================
#  9. CALENDAR / DAILY SUMMARY API
# =============================================================================

@api_view(['GET'])
@permission_classes([IsAuthenticated])
def calendar_data(request):
    try:
        year  = int(request.GET.get('year',  datetime.now().year))
        month = int(request.GET.get('month', datetime.now().month))

        daily_sales = Sale.objects.filter(
            date__year=year, date__month=month
        ).annotate(sale_date=TruncDate('date')).values('sale_date').annotate(
            total_revenue=Coalesce(Sum('total'),  Decimal('0')),
            total_profit =Coalesce(Sum('profit'), Decimal('0')),
            transaction_count=Count('id')
        ).order_by('sale_date')

        sale_dates = {}
        for d in daily_sales:
            if d['sale_date']:
                ds = d['sale_date'].strftime('%Y-%m-%d')
                sale_dates[ds] = {'date': ds, 'total_revenue': float(d['total_revenue']),
                                  'total_profit': float(d['total_profit']),
                                  'transaction_count': d['transaction_count']}

        for ds_obj in DailySummary.objects.filter(date__year=year, date__month=month, transaction_count__gt=0):
            ds = ds_obj.date.strftime('%Y-%m-%d')
            if ds not in sale_dates:
                sale_dates[ds] = {'date': ds, 'total_revenue': float(ds_obj.total_revenue),
                                  'total_profit': float(ds_obj.total_profit),
                                  'transaction_count': ds_obj.transaction_count}

        return Response({'year': year, 'month': month,
                         'summaries': sorted(sale_dates.values(), key=lambda x: x['date'])})
    except Exception as e:
        return Response({'error': str(e)}, status=status.HTTP_400_BAD_REQUEST)


@api_view(['GET'])
@permission_classes([IsAuthenticated])
def date_details(request, date_str):
    try:
        target_date = datetime.strptime(date_str, '%Y-%m-%d').date()
        day_start   = datetime.combine(target_date, time.min)
        day_end     = datetime.combine(target_date, time.max)
        if timezone.is_aware(timezone.now()):
            day_start = timezone.make_aware(day_start)
            day_end   = timezone.make_aware(day_end)

        sales             = Sale.objects.filter(date__gte=day_start, date__lte=day_end).prefetch_related('items__product')
        total_revenue     = sum(float(s.total)  for s in sales)
        total_profit      = sum(float(s.profit) for s in sales)
        transaction_count = sales.count()

        if transaction_count == 0:
            try:
                ds = DailySummary.objects.get(date=target_date)
                if ds.transaction_count > 0:
                    try: products_list = json.loads(ds.products_sold)
                    except: products_list = []
                    return Response({'date': date_str, 'total_revenue': float(ds.total_revenue),
                                     'total_profit': float(ds.total_profit),
                                     'transaction_count': ds.transaction_count,
                                     'best_seller_by_quantity': ds.best_seller_by_quantity,
                                     'best_seller_quantity':    ds.best_seller_quantity or 0,
                                     'best_seller_by_profit':   ds.best_seller_by_profit,
                                     'best_seller_profit':      float(ds.best_seller_profit) if ds.best_seller_profit else 0,
                                     'products_sold_list': products_list, 'source': 'summary'})
            except DailySummary.DoesNotExist:
                pass
            return Response({'date': date_str, 'total_revenue': 0, 'total_profit': 0,
                             'transaction_count': 0, 'products_sold_list': []})

        product_stats = {}
        for sale in sales:
            for item in sale.items.all():
                name   = item.product.name if item.product else 'Unknown Product'
                qty    = item.quantity
                profit = (float(item.price) - float(item.cost)) * qty
                if name in product_stats:
                    product_stats[name]['quantity'] += qty
                    product_stats[name]['profit']   += profit
                else:
                    product_stats[name] = {'name': name, 'quantity': qty, 'profit': profit}

        pl   = list(product_stats.values())
        bbq  = max(pl, key=lambda x: x['quantity']) if pl else None
        bbp  = max(pl, key=lambda x: x['profit'])   if pl else None
        pl.sort(key=lambda x: x['quantity'], reverse=True)

        return Response({'date': date_str, 'total_revenue': total_revenue, 'total_profit': total_profit,
                         'transaction_count': transaction_count,
                         'best_seller_by_quantity': bbq['name'] if bbq else None,
                         'best_seller_quantity':    bbq['quantity'] if bbq else 0,
                         'best_seller_by_profit':   bbp['name'] if bbp else None,
                         'best_seller_profit':      bbp['profit'] if bbp else 0,
                         'products_sold_list': pl})
    except Exception as e:
        import traceback; traceback.print_exc()
        return Response({'error': str(e)}, status=status.HTTP_400_BAD_REQUEST)


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def generate_summary(request):
    try:
        if 'date' in request.data:
            target_date = datetime.strptime(request.data['date'], '%Y-%m-%d').date()
            day_start   = datetime.combine(target_date, time.min)
            day_end     = datetime.combine(target_date, time.max)
            if timezone.is_aware(timezone.now()):
                day_start = timezone.make_aware(day_start)
                day_end   = timezone.make_aware(day_end)

            sales = Sale.objects.filter(date__gte=day_start, date__lte=day_end)
            total_revenue     = sum(float(s.total)  for s in sales)
            total_profit      = sum(float(s.profit) for s in sales)
            transaction_count = sales.count()

            product_stats = {}
            for sale in sales:
                for item in sale.items.all():
                    name   = item.product.name if item.product else 'Unknown'
                    qty    = item.quantity
                    profit = (float(item.price) - float(item.cost)) * qty
                    if name in product_stats:
                        product_stats[name]['quantity'] += qty
                        product_stats[name]['profit']   += profit
                    else:
                        product_stats[name] = {'name': name, 'quantity': qty, 'profit': profit}

            pl  = list(product_stats.values())
            bbq = max(pl, key=lambda x: x['quantity']) if pl else None
            bbp = max(pl, key=lambda x: x['profit'])   if pl else None

            DailySummary.objects.update_or_create(date=target_date, defaults={
                'total_revenue': total_revenue, 'total_profit': total_profit,
                'transaction_count': transaction_count,
                'best_seller_by_quantity': bbq['name']     if bbq else None,
                'best_seller_quantity':    bbq['quantity'] if bbq else 0,
                'best_seller_by_profit':   bbp['name']     if bbp else None,
                'best_seller_profit':      bbp['profit']   if bbp else 0,
            })
            return Response({'message': 'Summary generated successfully',
                             'summary': {'date': target_date.strftime('%Y-%m-%d'),
                                         'total_revenue': total_revenue,
                                         'total_profit': total_profit,
                                         'transaction_count': transaction_count}})
    except Exception as e:
        import traceback; traceback.print_exc()
        return Response({'error': str(e)}, status=status.HTTP_400_BAD_REQUEST)


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def cleanup_old_data(request):
    try:
        cutoff = datetime.now().date() - timedelta(days=365)
        deleted_count, _ = DailySummary.objects.filter(date__lt=cutoff).delete()
        return Response({'message': f'Deleted {deleted_count} old summaries', 'deleted_count': deleted_count})
    except Exception as e:
        return Response({'error': str(e)}, status=status.HTTP_400_BAD_REQUEST)


# =============================================================================
#  10. TRANSACTION CLEANUP API
# =============================================================================

@api_view(['POST'])
@permission_classes([IsAuthenticated])
def cleanup_old_transactions(request):
    try:
        days_threshold = max(int(request.data.get('days', 2)), 2)
        now       = timezone.now()
        today     = now.date()
        yesterday = today - timedelta(days=1)

        cutoff_time     = now - timedelta(days=days_threshold)
        yesterday_start = timezone.make_aware(datetime.combine(yesterday, time.min))
        old_sales       = Sale.objects.filter(date__lt=cutoff_time).filter(date__lt=yesterday_start)

        if not old_sales.exists():
            return Response({'message': 'No old transactions to delete (Today and Yesterday are protected)',
                             'deleted_count': 0, 'status': 'success'})

        for target_date in set(s.date.date() for s in old_sales):
            if target_date < yesterday:
                DailySummary.generate_summary_for_date(target_date)

        count, breakdown = old_sales.delete()
        return Response({'message': f'Deleted {count} transaction records older than {days_threshold} day(s)',
                         'deleted_count': count, 'deleted_breakdown': breakdown, 'status': 'success'})
    except Exception as e:
        import traceback; traceback.print_exc()
        return Response({'error': str(e), 'status': 'error'}, status=status.HTTP_400_BAD_REQUEST)
import { createRouter, createWebHistory, type RouteRecordRaw } from 'vue-router'

const routes: RouteRecordRaw[] = [
  { path: '/', name: 'trips', component: () => import('./pages/TripsPage.vue') },
  {
    path: '/trips/:id/history',
    name: 'history',
    component: () => import('./pages/HistoryPage.vue'),
    props: true,
  },
  { path: '/:pathMatch(.*)*', redirect: '/' },
]

export const router = createRouter({
  history: createWebHistory(),
  routes,
})

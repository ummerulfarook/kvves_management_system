import api from './axios'


export const getDailyEntries = (params) => api.get('/collections/daily/', { params })
export const createDailyEntry = (data) => api.post('/collections/daily/', data)
export const updateDailyEntry = (id, data) => api.patch(`/collections/daily/${id}/`, data)
export const getDailySummary = (params) => api.get('/collections/summary/', { params })
export const deleteDailyEntry = (id) => api.delete(`/collections/daily/${id}/`)

// Other Income (Old Welfares, Old Loans, Misc)
export const getOtherIncomes = (params) => api.get('/collections/other-income/', { params })
export const createOtherIncome = (data) => api.post('/collections/other-income/', data)
export const updateOtherIncome = (id, data) => api.patch(`/collections/other-income/${id}/`, data)
export const voidOtherIncome = (id, data) => api.post(`/collections/other-income/${id}/void/`, data)

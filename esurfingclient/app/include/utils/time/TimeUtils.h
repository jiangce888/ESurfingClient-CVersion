#ifndef ESURFINGCLIENT_TIMEUTILS_H
#define ESURFINGCLIENT_TIMEUTILS_H

#include "core/States.h"

#include <stdbool.h>
#include <stdint.h>

/* 时间: 墙钟 / 单调钟 / 睡眠 / 格式化 */

/**
 * @brief 获取当前时间的毫秒时间戳 (墙钟, 会被 NTP / 改时钟影响, 只用于显示)
 * @return 64位时间戳
 */
uint64_t get_cur_tm_ms(void);

/**
 * @brief 获取单调递增的毫秒时间戳 (从系统启动算起, 不受改时钟影响)
 *
 * 凡是"测间隔"的地方都必须用它, 不能用 get_cur_tm_ms():
 * OpenWrt 没有 RTC, 开机后 NTP 一同步就会把墙钟整体前跳 (几十秒到几十年都可能),
 * 拿墙钟做减法的超时判断会当场误判。
 * @return 毫秒时间戳, 失败时返回 0
 */
uint64_t get_steady_tm_ms(void);

/**
 * @brief 计算从今天起的第 N 天指定本地时刻的墙钟毫秒时间戳
 *
 * 用于用户的“每天/每两天固定时间重新认证”计划。按成功登录时的本地日期
 * 向后推 N 天，避免当天登录后马上触发一次额外的重新认证。
 *
 * @param days_ahead 向后天数 (1-31)
 * @param minute_of_day 当天分钟数 (0-1439)
 * @param due_ms 输出墙钟毫秒时间戳
 * @return 时间有效且换算成功返回 true
 */
bool get_scheduled_wall_ms(uint8_t days_ahead, uint16_t minute_of_day, uint64_t* due_ms);

/**
 * @brief 睡眠
 * @param ms 毫秒
 * @param can_stop 能否被打断
 */
void sleep_ms(uint64_t ms, bool can_stop);

/**
 * @brief 获取当前时间
 * @param buf 时间戳缓冲区
 * @param fmt 格式
 */
void get_fmt_time(char* buf, TimeFormat fmt);

#endif
